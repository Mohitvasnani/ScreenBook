package com.mohit.screenbook.hold;

import com.mohit.screenbook.catalogue.SeatMapQuery;
import com.mohit.screenbook.catalogue.SeatRepository;
import com.mohit.screenbook.catalogue.SeatStatus;
import com.mohit.screenbook.catalogue.SeatView;
import com.mohit.screenbook.catalogue.ShowtimePricingInputs;
import com.mohit.screenbook.catalogue.ShowtimeQuery;
import com.mohit.screenbook.common.HoldAlreadyConvertedException;
import com.mohit.screenbook.common.NotFoundException;
import com.mohit.screenbook.common.SeatsUnavailableException;
import com.mohit.screenbook.common.UnavailableSeat;
import com.mohit.screenbook.common.ValidationFailedException;
import com.mohit.screenbook.pricing.PriceBreakdown;
import com.mohit.screenbook.pricing.PricingRules;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.mohit.screenbook.common.ShowtimeStartedException;
import com.mohit.screenbook.pricing.PriceLineView;
import com.mohit.screenbook.pricing.PricingGroupView;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.LinkedHashMap;

@Service
public class HoldService {

    private final SeatRepository seats;
    private final SeatMapQuery seatMap;
    private final ShowtimeQuery showtimes;
    private final SeatHoldRepository holds;
    private final PricingRules pricing;
    private final Clock clock;
    private final Duration ttl;
    private final int guestMaxSeats;
    private final int memberMaxSeats;

    HoldService(SeatRepository seats, SeatMapQuery seatMap, ShowtimeQuery showtimes,
                SeatHoldRepository holds, PricingRules pricing, Clock clock,
                @Value("${screenbook.hold.ttl-seconds}") long ttlSeconds,
                @Value("${screenbook.holds.max-seats-guest}") int guestMaxSeats,
                @Value("${screenbook.holds.max-seats-member}") int memberMaxSeats) {
        this.seats = seats;
        this.seatMap = seatMap;
        this.showtimes = showtimes;
        this.holds = holds;
        this.pricing = pricing;
        this.clock = clock;
        this.ttl = Duration.ofSeconds(ttlSeconds);
        this.guestMaxSeats = guestMaxSeats;
        this.memberMaxSeats = memberMaxSeats;
    }

    /**
     * Lock, check, price, insert, in one transaction. Locking before reading availability means a
     * loser blocks, wakes after the winner commits, sees HELD, and gets a 409. Locks are taken in
     * ascending seat id order, which is what prevents deadlock: [5, 9] and [9, 5] taken as asked
     * would each hold one and wait, and Postgres would kill one with 40P01. One lock per statement,
     * because ORDER BY says the order rows return, not the order they are locked. userId is null
     * for a guest and arrives as a parameter, not from SecurityContextHolder, so the service stays
     * testable.
     */
    @Transactional
    public HoldResponse claim(long showtimeId, List<Long> seatIds, UUID userId) {

        // A repeated seat is a client bug, rejected as a validation failure rather than deduped.
        Set<Long> distinct = new LinkedHashSet<>(seatIds);
        if (distinct.size() != seatIds.size()) {
            throw new ValidationFailedException("seatIds must not repeat a seat.");
        }

        // The cap depends on who is asking, so it lives here, not on the request. Checked before
        // any lock so a doomed request makes nobody wait.
        int cap = userId == null ? guestMaxSeats : memberMaxSeats;
        if (seatIds.size() > cap) {
            throw new ValidationFailedException(userId == null
                    ? "Guests can book up to %d seats. Sign in to book up to %d."
                    .formatted(guestMaxSeats, memberMaxSeats)
                    : "A booking can cover at most %d seats.".formatted(memberMaxSeats));
        }

        // 1. Lock in ascending id order. Doubles as proof each seat exists.
        List<Long> ordered = distinct.stream().sorted().toList();
        for (Long seatId : ordered) {
            seats.findByIdForUpdate(seatId)
                    .orElseThrow(() -> new NotFoundException(
                            "No seat with id %d.".formatted(seatId)));
        }

        // 2. Read availability and listed prices inside the locks, in one query.
        List<SeatView> rows = seatMap.seatsByIds(showtimeId, ordered);

        // A seat outside this showtime's screen returns no row: a 404, not a 409.
        if (rows.size() != ordered.size()) {
            throw new NotFoundException(
                    "One or more seats do not belong to showtime %d.".formatted(showtimeId));
        }


        List<UnavailableSeat> unavailable = rows.stream()
                .filter(row -> row.status() != SeatStatus.AVAILABLE)
                .map(row -> new UnavailableSeat(
                        row.id(), row.rowLabel(), row.seatNumber(), row.status().name()))
                .toList();

        // All or nothing. Nothing was written, so the rollback has nothing to undo.
        if (!unavailable.isEmpty()) {
            throw new SeatsUnavailableException(seatIds.size(), unavailable);
        }

        // 3. Price it, freeze it, insert. The locks release on commit.
        Instant now = clock.instant();

        // Occupancy is read inside the locks and before the insert, so the price reflects the
        // moment of the claim and not this request's own seats.
        ShowtimePricingInputs inputs = showtimes.pricingInputsFor(showtimeId);
        // A started screening cannot be booked. Same boundary as ShowtimeQuery.UPCOMING (starts_at
        // > now()). Checked after the locks because startsAt arrives free with the occupancy read.
        // It also stops hours-to-showtime going negative and surcharging a film that already ended.
        if (!inputs.startsAt().isAfter(now)) {
            throw new ShowtimeStartedException();
        }
                    // One breakdown per tier, each against its own listed price. Percentages are
                    // the same for every tier; only the base differs. The first seat in a tier
                    // speaks for it, and computeIfAbsent prices it once.
        Map<Long, String> tierBySeat = new LinkedHashMap<>();
        Map<String, PriceBreakdown> priceByTier = new LinkedHashMap<>();
        for (SeatView row : rows) {
            tierBySeat.put(row.id(), row.tier());
            priceByTier.computeIfAbsent(row.tier(), tier ->
                    pricing.priceFor(row.basePriceMinor(), inputs.facts(), now));
        }

        SeatHold hold = holds.save(
                SeatHold.claim(showtimeId, tierBySeat, priceByTier, now, ttl));
        Map<Long, Integer> frozen = frozenPrices(hold);
        return new HoldResponse(
                hold.getId(), showtimeId,
                seatViews(rows, frozen), total(frozen), rows.getFirst().currency(),
                pricingGroups(hold, rows, frozen),
                hold.getExpiresAt(), ttl.toSeconds());
    }

    /**
     * One hold, so the client's URL survives a refresh. Seats are lazy and open-in-view is off, so
     * they are read here, inside the transaction. Prices come off the hold, not the view, so a
     * reload quotes what was agreed. The view is still read for row and number.
     */
    @Transactional(readOnly = true)
    public HoldDetailResponse get(UUID holdId) {
        SeatHold hold = holds.findById(holdId)
                .orElseThrow(() -> new NotFoundException(
                        "No hold with id %s.".formatted(holdId)));

        List<Long> seatIds = hold.getSeats().stream()
                .map(HoldSeat::getSeatId)
                .sorted()
                .toList();

        List<SeatView> rows = seatMap.seatsByIds(hold.getShowtimeId(), seatIds);
        if (rows.size() != seatIds.size()) {
            throw new IllegalStateException(
                    "Hold %s references seats that do not exist".formatted(holdId));
        }

        Instant now = clock.instant();
        Map<Long, Integer> frozen = frozenPrices(hold);
        return new HoldDetailResponse(
                hold.getId(), hold.getShowtimeId(),
                seatViews(rows, frozen), total(frozen), rows.getFirst().currency(),
                pricingGroups(hold, rows, frozen),
                hold.getExpiresAt(), hold.remainingSeconds(now),
                apiStatus(hold.stateAt(now)));
    }

    /**
     * Hands seats back early. One hold, one release: a hold is atomic both ways.
     */
    @Transactional
    public void release(UUID holdId) {
        Instant now = clock.instant();

        if (holds.releaseIfActive(holdId, now) == 1) {
            return;
        }

        // Nothing updated means no such hold or already ended. One read tells which, only on this
        // cold path.
        SeatHold hold = holds.findById(holdId)
                .orElseThrow(() -> new NotFoundException(
                        "No hold with id %s.".formatted(holdId)));

        if (hold.stateAt(now) == SeatHold.State.CONVERTED) {
            throw new HoldAlreadyConvertedException(
                    "That hold is already a booking and cannot be released.");
        }

        // Expired or already released: the seats are free, so DELETE reports success.
    }

    // Labels come from the view, prices from the hold. Rows arrive ordered by row then number.
    private static List<HeldSeatView> seatViews(List<SeatView> rows,
                                                Map<Long, Integer> frozen) {
        return rows.stream()
                .map(row -> new HeldSeatView(
                        row.id(), row.rowLabel(), row.seatNumber(),
                        row.tier(), frozen.get(row.id())))
                .toList();
    }

    private static Map<Long, Integer> frozenPrices(SeatHold hold) {
        return hold.getSeats().stream()
                .collect(Collectors.toMap(HoldSeat::getSeatId, HoldSeat::getPriceMinor));
    }

    // One group per tier, from what was frozen at claim time. Only lines that moved the price are
    // returned; zero bands stay in the database so an old hold stays distinguishable from one where
    // the rule did not fire. base plus every stored line must equal the adjusted price. Nothing
    // checks that at runtime; the quoted-equals-charged test pins it.
    private static List<PricingGroupView> pricingGroups(SeatHold hold,
                                                        List<SeatView> rows,
                                                        Map<Long, Integer> frozen) {
        return hold.getPriceGroups().stream()
                .map(group -> {
                    String tier = group.getTier();

                    List<SeatView> inTier = rows.stream()
                            .filter(row -> row.tier().equals(tier))
                            .toList();

                    List<PriceLineView> lines = hold.getPriceRules().stream()
                            .filter(rule -> rule.getTier().equals(tier))
                            .filter(rule -> rule.getBasisPoints() != 0)
                            .map(rule -> new PriceLineView(
                                    rule.getCode(), rule.getLabel(),
                                    rule.getBasisPoints(), rule.getAdjustmentMinor()))
                            .toList();

                    // Every seat in a tier has the same price, so the first speaks for the group.
                    int adjusted = frozen.get(inTier.getFirst().id());

                    return new PricingGroupView(
                            tier, inTier.size(),
                            group.getBasePriceMinor(), adjusted, lines);
                })
                .toList();
    }

    private static int total(Map<Long, Integer> frozen) {
        return frozen.values().stream().mapToInt(Integer::intValue).sum();
    }

    private static HoldStatus apiStatus(SeatHold.State state) {
        return switch (state) {
            case ACTIVE -> HoldStatus.ACTIVE;
            case CONVERTED -> HoldStatus.CONVERTED;
            case EXPIRED, RELEASED -> HoldStatus.EXPIRED;
        };
    }
}
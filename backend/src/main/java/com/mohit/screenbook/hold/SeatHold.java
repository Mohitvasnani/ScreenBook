package com.mohit.screenbook.hold;

import com.mohit.screenbook.pricing.PriceBreakdown;
import com.mohit.screenbook.pricing.PriceRule;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.UuidGenerator;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Entity
@Table(name = "seat_hold")
public class SeatHold {

    /**
     * RELEASED is internal; the API reports it as EXPIRED.
     */
    public enum State { ACTIVE, EXPIRED, CONVERTED, RELEASED }

    @Id
    @UuidGenerator(style = UuidGenerator.Style.VERSION_7)
    private UUID id;

    @Column(name = "showtime_id", nullable = false, updatable = false)
    private Long showtimeId;


    /**
     * A Set because the primary key is (hold_id, seat_id), and a List without @OrderColumn is an
     * unordered bag anyway. Element collections are rewritten wholesale on change, which never
     * happens here because a hold's seats are fixed at claim. LAZY, so it must be read inside the
     * transaction (open-in-view is off).
     */
    @ElementCollection
    @CollectionTable(
            name = "hold_seat",
            joinColumns = @JoinColumn(name = "hold_id")
    )
    private Set<HoldSeat> seats = new LinkedHashSet<>();

    /**
     * Why the price is what it is, frozen with it. One row per rule, zero bands included, so an old
     * hold stays distinguishable from one where the rule did not fire. getPriceRules sorts, so
     * display order is decided in one place.
     */
    @ElementCollection
    @CollectionTable(
            name = "hold_price_rule",
            joinColumns = @JoinColumn(name = "hold_id")
    )
    private Set<HoldPriceRule> priceRules = new LinkedHashSet<>();

    /**
     * One row per tier, with its listed price. Rules hang off these by composite foreign key. A
     * sibling, not a parent, because Hibernate cannot nest a collection inside an embeddable; the
     * database enforces the link. getPriceGroups sorts.
     */
    @ElementCollection
    @CollectionTable(
            name = "hold_price_group",
            joinColumns = @JoinColumn(name = "hold_id")
    )
    private Set<HoldPriceGroup> priceGroups = new LinkedHashSet<>();

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "expires_at", nullable = false, updatable = false)
    private Instant expiresAt;

    @Column(name = "booked_at")
    private Instant bookedAt;

    @Column(name = "released_at")
    private Instant releasedAt;

    /**
     * One version for the whole hold. The conversion's UPDATE carries AND version = ?, so a second
     * writer affects zero rows. It sits on the parent, with an owned collection, because with
     * mappedBy changes to children would not bump it and the lock would be weaker than it looks.
     */
    @Version
    private long version;

    protected SeatHold() {
    }

    /**
     * The only way to create a hold. Every seat gets its tier's adjusted price, and each tier in
     * use gets one group row and one row per rule. priceByTier may hold more tiers than are used.
     * The empty check is a backstop: @Size(min = 1, max = 20) rejects it over HTTP first.
     */
    public static SeatHold claim(Long showtimeId,
                                 Map<Long, String> tierBySeat,
                                 Map<String, PriceBreakdown> priceByTier,
                                 Instant now, Duration ttl) {
        if (tierBySeat == null || tierBySeat.isEmpty()) {
            throw new IllegalArgumentException("A hold must cover at least one seat");
        }

        SeatHold hold = new SeatHold();
        hold.showtimeId = showtimeId;
        hold.createdAt = now;
        hold.expiresAt = now.plus(ttl);

        for (Map.Entry<Long, String> seat : tierBySeat.entrySet()) {
            // The showtime is copied into each child for the composite foreign key. Only the parent
            // knows it, so children are built here.
            PriceBreakdown price = priceOf(priceByTier, seat.getValue());
            hold.seats.add(HoldSeat.of(
                    seat.getKey(), showtimeId, price.adjustedPriceMinor()));
        }

        for (String tier : new LinkedHashSet<>(tierBySeat.values())) {
            PriceBreakdown price = priceOf(priceByTier, tier);
            hold.priceGroups.add(HoldPriceGroup.of(tier, price.basePriceMinor()));

            for (PriceRule rule : price.rules()) {
                hold.priceRules.add(HoldPriceRule.of(
                        tier, rule.code(), rule.label(),
                        rule.basisPoints(), rule.adjustmentMinor(), rule.sortOrder()));
            }
        }

        return hold;
    }

    private static PriceBreakdown priceOf(Map<String, PriceBreakdown> priceByTier,
                                          String tier) {
        PriceBreakdown price = priceByTier.get(tier);
        if (price == null) {
            throw new IllegalArgumentException("No price for tier " + tier);
        }
        return price;
    }

    /**
     * The whole state machine in one expression. Nothing stores the state; it comes from three
     * timestamps, the same rule the availability query applies in SQL. One state per hold.
     */
    public State stateAt(Instant now) {
        if (bookedAt != null) return State.CONVERTED;
        if (releasedAt != null) return State.RELEASED;
        if (!expiresAt.isAfter(now)) return State.EXPIRED;
        return State.ACTIVE;
    }

    /**
     * Backstop, not the error path: the service checks first and throws the right problem type.
     */
    public void markBooked(Instant now) {
        State state = stateAt(now);
        if (state != State.ACTIVE) {
            throw new IllegalStateException("Cannot book a hold in state " + state);
        }
        this.bookedAt = now;
    }

    public void release(Instant now) {
        State state = stateAt(now);
        if (state != State.ACTIVE) {
            throw new IllegalStateException("Cannot release a hold in state " + state);
        }
        this.releasedAt = now;
    }

    /**
     * Never negative, so the countdown cannot start below zero.
     */
    public long remainingSeconds(Instant now) {
        return Math.max(0, Duration.between(now, expiresAt).toSeconds());
    }

    public UUID getId() { return id; }
    public Long getShowtimeId() { return showtimeId; }
    public Instant getExpiresAt() { return expiresAt; }
    public long getVersion() { return version; }

    /**
     * Unmodifiable. No ordering guarantee; anything displaying seats sorts by row and number from
     * the seat table.
     */
    public Set<HoldSeat> getSeats() {
        return Set.copyOf(seats);
    }

    /**
     * Ordered for display.
     */
    public List<HoldPriceRule> getPriceRules() {
        return priceRules.stream()
                .sorted(Comparator.comparingInt(HoldPriceRule::getSortOrder))
                .toList();
    }

    /**
     * Cheapest first, ties broken by tier code, so order depends on the data and not on Set
     * iteration.
     */
    public List<HoldPriceGroup> getPriceGroups() {
        return priceGroups.stream()
                .sorted(Comparator.comparingInt(HoldPriceGroup::getBasePriceMinor)
                        .thenComparing(HoldPriceGroup::getTier))
                .toList();
    }

    /**
     * Derived, never stored, as in Booking.totalMinor.
     */
    public int totalMinor() {
        return seats.stream().mapToInt(HoldSeat::getPriceMinor).sum();
    }
}
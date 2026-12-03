package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.pricing.PricingRules;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

/**
 * Showtimes, priced: one pricing call per screening, since the rules are facts about the screening.
 * One clock reading for the whole list, so no row crosses a lead-time boundary halfway down.
 */
@Service
public class ShowtimeListService {

    private final ShowtimeQuery showtimes;
    private final PricingRules pricing;
    private final Clock clock;

    ShowtimeListService(ShowtimeQuery showtimes, PricingRules pricing, Clock clock) {
        this.showtimes = showtimes;
        this.pricing = pricing;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<ShowtimeSummary> upcoming(long cinemaId, int limit) {
        Instant now = clock.instant();

        return showtimes.upcomingRows(cinemaId, limit).stream()
                .map(row -> priced(row, now))
                .toList();
    }

    /**
     * One calendar day at a cinema, by the cinema's own calendar. The range is worked out here
     * because it is a rule about calendars, not rows. A day in the past is empty, not an error.
     */
    @Transactional(readOnly = true)
    public List<ShowtimeSummary> onDay(long cinemaId, LocalDate date, int limit) {
        Instant now = clock.instant();
        ZoneId zone = showtimes.cinemaZone(cinemaId);

        return showtimes.rowsOnDay(
                        cinemaId,
                        now,
                        date.atStartOfDay(zone).toInstant(),
                        date.plusDays(1).atStartOfDay(zone).toInstant(),
                        limit)
                .stream()
                .map(row -> priced(row, now))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<ShowtimeDay> days(long cinemaId) {
        Instant now = clock.instant();
        return showtimes.daysFrom(cinemaId, now, showtimes.cinemaZone(cinemaId));
    }

    /**
     * One screening, priced like a row in the list. Prices are live, not frozen.
     */
    @Transactional(readOnly = true)
    public ShowtimeSummary one(long showtimeId) {
        return priced(showtimes.oneRow(showtimeId), clock.instant());
    }

    // Shared so a screening read alone and in a list are priced by the same code.
    private ShowtimeSummary priced(ShowtimeRow row, Instant now) {
        return new ShowtimeSummary(
                row.id(),
                row.cinemaId(),
                row.filmTitle(),
                row.posterPath(),
                row.screenName(),
                row.startsAt(),
                row.runtimeMinutes(),
                row.baseFromPriceMinor(),
                pricing.priceFor(row.baseFromPriceMinor(), row.facts(), now)
                        .adjustedPriceMinor(),
                row.currency(),
                row.seatsTotal() - row.seatsTaken(),
                row.seatsTotal());
    }
}
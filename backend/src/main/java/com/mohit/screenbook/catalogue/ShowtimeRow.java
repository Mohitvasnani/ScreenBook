package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.pricing.ScreeningFacts;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

/**
 * One row of the upcoming-showtimes query. Internal: ShowtimeSummary is the JSON shape. seatsTaken,
 * not seatsAvailable, because that is what showtime_occupancy reports and what the rules want.
 */
public record ShowtimeRow(
        long id,
        long cinemaId,
        String filmTitle,
        String screenName,
        Instant startsAt,
        // The cinema's zone, for the pricing rules. Not on ShowtimeSummary, since a listing is
        // scoped to one cinema.
        ZoneId zone,
        int runtimeMinutes,
        int baseFromPriceMinor,
        String currency,
        int seatsTaken,
        int seatsTotal,
        // Both nullable. releasedOn feeds the fifth pricing rule and stops here. posterPath is
        // passed through.
        LocalDate releasedOn,
        String posterPath
) {

    public ScreeningFacts facts() {
        return new ScreeningFacts(seatsTaken, seatsTotal, startsAt, zone, releasedOn);
    }
}
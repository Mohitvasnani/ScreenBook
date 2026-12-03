package com.mohit.screenbook.catalogue;

import java.time.Instant;

/**
 * One row of GET /api/showtimes. priceMinor is the cheapest seat on sale after the rules,
 * basePriceMinor what it is listed at, so a list can say "higher than usual" without arithmetic. No
 * rule breakdown: those belong on the seat map and checkout. posterPath is TMDB's path, not a URL,
 * so the client picks the size; nullable. releasedOn is a pricing input and not sent.
 */
public record ShowtimeSummary(
        long id,
        long cinemaId,
        String filmTitle,
        String posterPath,
        String screenName,
        Instant startsAt,
        int runtimeMinutes,
        int basePriceMinor,
        int priceMinor,
        String currency,
        int seatsAvailable,
        int seatsTotal
) {
}
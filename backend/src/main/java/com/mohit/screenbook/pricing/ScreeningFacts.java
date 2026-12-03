package com.mohit.screenbook.pricing;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

/**
 * Everything about a screening that changes a seat's price. priceFor had grown to six positional
 * parameters, two of them Instants that compiled when transposed. Owned by pricing: catalogue
 * already depends on pricing, so pricing importing ShowtimePricingInputs would be a cycle.
 * releasedOn is nullable because film.released_on is, and null means unknown, not new.
 */
public record ScreeningFacts(int seatsTaken, int seatsTotal,
                             Instant startsAt, ZoneId zone,
                             LocalDate releasedOn) {
}
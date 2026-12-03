package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.pricing.ScreeningFacts;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

/**
 * Everything the pricing rules need about a screening, in one read. Not exposed over HTTP. zone and
 * startsAt are read together because the evening and weekend rules need a local clock. releasedOn
 * is nullable. The mapping lives here so one place knows which column feeds which field.
 */
public record ShowtimePricingInputs(int seatsTaken, int seatsTotal,
                                    Instant startsAt, ZoneId zone,
                                    LocalDate releasedOn) {

    public ScreeningFacts facts() {
        return new ScreeningFacts(seatsTaken, seatsTotal, startsAt, zone, releasedOn);
    }
}
package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.pricing.ScreeningFacts;

/**
 * One screening in the from-price window for one cinema. Internal: the result reaches the wire as
 * NearestCinema.fromPriceMinor. Holds ScreeningFacts itself rather than restating its fields: these
 * rows feed the pricing rules and nothing else, so there is no second shape to agree with.
 * baseFromPriceMinor is the cheapest listed seat, which is always in the cheapest tier since all
 * five rules are facts about the screening. No currency: the price is in the cinema's own currency.
 */
public record FromPriceRow(long cinemaId,
                           int baseFromPriceMinor,
                           ScreeningFacts facts) {
}
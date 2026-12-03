package com.mohit.screenbook.catalogue;

/**
 * One seat in GET /api/showtimes/{id}/seats. basePriceMinor is the listed price and priceMinor is
 * the price now, after the rules. Neither is frozen: a price is only promised once a hold exists.
 */
public record SeatMapSeat(
        long id,
        String rowLabel,
        int seatNumber,
        SeatStatus status,
        String tier,
        String tierName,
        int basePriceMinor,
        int priceMinor,
        String currency
) {
}
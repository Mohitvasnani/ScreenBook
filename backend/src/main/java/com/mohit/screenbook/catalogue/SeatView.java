package com.mohit.screenbook.catalogue;

/**
 * One row of the seat_availability view. Internal: SeatMapSeat is the JSON shape. This carries the
 * listed price and the response carries the price after the rules. tier is a String because tiers
 * live in the seat_tier table, so adding one is a row, not a code change.
 */
public record SeatView(
        long id,
        String rowLabel,
        int seatNumber,
        SeatStatus status,
        String tier,
        String tierName,
        int basePriceMinor,
        String currency
) {
}
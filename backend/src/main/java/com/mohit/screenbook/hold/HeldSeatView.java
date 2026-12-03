package com.mohit.screenbook.hold;

/**
 * One seat on a hold, as the API reports it. Field names are the JSON keys and must agree with
 * docs/api-contract.md.
 */
public record HeldSeatView(
        long seatId,
        String rowLabel,
        int seatNumber,
        String tier,
        int priceMinor
) {
}
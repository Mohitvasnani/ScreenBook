package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.pricing.PriceRateView;

import java.util.List;

/**
 * priceRules lists only the rules currently moving prices, as percentages. Empty means every seat
 * is at its listed price. aisleAfter is the seat numbers after which the room has a gangway, and
 * the client derives blocks from it. An empty list is a room with no aisle, not an error.
 */
public record SeatMapResponse(
        long showtimeId,
        List<SeatMapSeat> seats,
        List<Integer> aisleAfter,
        List<PriceRateView> priceRules
) {
}
package com.mohit.screenbook.booking;

import java.time.Instant;
import java.util.List;

/**
 * One booking, for the 201 and GET /api/bookings/{reference}. Seats are ordered by row then number.
 * totalPaidMinor is their sum, not a stored column.
 */
public record BookingResponse(
        String bookingReference,
        long showtimeId,
        String filmTitle,
        String screenName,
        Instant startsAt,
        List<BookedSeat> seats,
        int totalPaidMinor,
        String currency,
        Instant bookedAt
) {
    /**
     * tier comes from the seat, which never changes. pricePaidMinor is what booking_seat recorded
     * as charged.
     */
    public record BookedSeat(
            String rowLabel,
            int seatNumber,
            String tier,
            int pricePaidMinor
    ) {
    }
}
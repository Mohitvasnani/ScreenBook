package com.mohit.screenbook.booking;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.UUID;

/**
 * Only the hold id identifies what is booked: the hold knows its seats and showtime. email is for
 * guests. BookingService requires it when nobody is signed in, because only it knows whether there
 * is a user.
 */
public record CreateBookingRequest(
        @NotNull(message = "is required") UUID holdId,

        @Email(message = "must be a valid email address")
        @Size(max = 254, message = "is too long")
        String email
) {
}
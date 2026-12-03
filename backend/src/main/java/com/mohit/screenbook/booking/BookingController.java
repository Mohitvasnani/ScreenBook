package com.mohit.screenbook.booking;

import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.UUID;

@RestController
@RequestMapping("/api/bookings")
public class BookingController {

    /**
     * Two dependencies rather than a facade: retry safety belongs to the write, and a read has
     * nothing to be idempotent about.
     */
    private final IdempotentBookings idempotentBookings;
    private final BookingService bookings;

    BookingController(IdempotentBookings idempotentBookings, BookingService bookings) {
        this.idempotentBookings = idempotentBookings;
        this.bookings = bookings;
    }

    /**
     * Idempotency-Key is optional. A null Jwt is a guest booking, not a rejection.
     */
    @PostMapping
    public ResponseEntity<BookingResponse> create(
            @Valid @RequestBody CreateBookingRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @AuthenticationPrincipal Jwt jwt) {

        UUID userId = jwt == null ? null : UUID.fromString(jwt.getSubject());

        BookingResponse booking = idempotentBookings.confirm(
                request.holdId(), idempotencyKey, userId, request.email());

        return ResponseEntity
                .created(URI.create("/api/bookings/" + booking.bookingReference()))
                .body(booking);
    }

    /**
     * Public on purpose: the reference is the ticket, and the URL should reload and share. Guessing
     * one means guessing six base32 characters.
     */
    @GetMapping("/{reference}")
    public BookingResponse get(@PathVariable String reference) {
        return bookings.find(reference);
    }
}

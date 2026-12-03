package com.mohit.screenbook.booking;

import com.mohit.screenbook.common.Emails;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import org.hibernate.annotations.UuidGenerator;

import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * A booking never changes once written, so every column is updatable = false and there is no
 * @Version. Cancellation would be a new row, not an edit.
 */
@Entity
@Table(name = "booking")
public class Booking {

    @Id
    @UuidGenerator(style = UuidGenerator.Style.VERSION_7)
    private UUID id;

    @Column(nullable = false, updatable = false)
    private String reference;

    @Column(name = "hold_id", nullable = false, updatable = false)
    private UUID holdId;

    @Column(name = "showtime_id", nullable = false, updatable = false)
    private Long showtimeId;

    /**
     * Null for a guest booking. Set when someone was signed in at the moment they confirmed; "my
     * bookings" is built on it.
     */
    @Column(name = "user_id", updatable = false)
    private UUID userId;

    /**
     * Null unless supplied, and only for sending a confirmation. Never used to decide ownership: an
     * unverified address would let anyone claim another person's history by signing up with it.
     */
    @Column(updatable = false)
    private String email;

    @ElementCollection
    @CollectionTable(
            name = "booking_seat",
            joinColumns = @JoinColumn(name = "booking_id")
    )
    private Set<BookingSeat> seats = new LinkedHashSet<>();

    @Column(nullable = false, updatable = false)
    private String currency;

    @Column(name = "booked_at", nullable = false, updatable = false)
    private Instant bookedAt;

    protected Booking() {
    }

    /**
     * Takes plain values rather than a SeatHold, so this package does not depend on hold. Prices
     * come as a map from seat id, so a seat cannot be listed twice and every seat must have a
     * price.
     */
    public static Booking of(UUID holdId, Long showtimeId,
                             Map<Long, Integer> pricesBySeatId, String currency,
                             String reference, UUID userId, String email, Instant now) {
        if (pricesBySeatId == null || pricesBySeatId.isEmpty()) {
            throw new IllegalArgumentException("A booking must cover at least one seat");
        }

        Booking booking = new Booking();
        booking.holdId = holdId;
        booking.showtimeId = showtimeId;
        booking.currency = currency;
        booking.reference = reference;
        booking.userId = userId;
        // Normalised here as well, because this is the last thing to touch the value before the
        // CHECK on the column.
        booking.email = Emails.normalise(email);
        booking.bookedAt = now;
        pricesBySeatId.forEach((seatId, priceMinor) ->
                booking.seats.add(BookingSeat.of(seatId, showtimeId, priceMinor)));
        return booking;
    }

    public UUID getId() { return id; }
    public String getReference() { return reference; }
    public UUID getHoldId() { return holdId; }
    public Long getShowtimeId() { return showtimeId; }
    public UUID getUserId() { return userId; }
    public String getEmail() { return email; }
    public String getCurrency() { return currency; }
    public Instant getBookedAt() { return bookedAt; }

    /**
     * Unmodifiable: seats are fixed once written.
     */
    public Set<BookingSeat> getSeats() {
        return Set.copyOf(seats);
    }

    /**
     * Derived, never stored, so it cannot drift from its lines.
     */
    public int totalMinor() {
        return seats.stream().mapToInt(BookingSeat::getPricePaidMinor).sum();
    }
}

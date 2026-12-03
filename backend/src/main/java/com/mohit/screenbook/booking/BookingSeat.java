package com.mohit.screenbook.booking;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

import java.util.Objects;

/**
 * One seat on a booking, with what it cost. @Embeddable for the same reason as HoldSeat: no
 * identity of its own, and the primary key is (booking_id, seat_id).
 */
@Embeddable
public class BookingSeat {

    @Column(name = "seat_id", nullable = false, updatable = false)
    private Long seatId;

    /**
     * The parent's showtime, copied down so booking_seat can carry UNIQUE (showtime_id, seat_id).
     * That constraint is the line the project rests on: two people cannot own the same seat at the
     * same screening. The composite foreign key keeps the copy honest.
     */
    @Column(name = "showtime_id", nullable = false, updatable = false)
    private Long showtimeId;

    /**
     * What was charged, recorded rather than referenced, so a later price change does not rewrite
     * history.
     */
    @Column(name = "price_paid_minor", nullable = false, updatable = false)
    private int pricePaidMinor;

    protected BookingSeat() {
        // Hibernate needs a no-arg constructor.
    }

    static BookingSeat of(Long seatId, Long showtimeId, int pricePaidMinor) {
        BookingSeat booked = new BookingSeat();
        booked.seatId = seatId;
        booked.showtimeId = showtimeId;
        booked.pricePaidMinor = pricePaidMinor;
        return booked;
    }

    public Long getSeatId() { return seatId; }
    public int getPricePaidMinor() { return pricePaidMinor; }

    Long getShowtimeId() { return showtimeId; }

    /**
     * Identity is (seat, showtime), excluding price, matching the primary key and unique
     * constraint. Including the price would let the Set hold two elements Postgres rejects as
     * duplicates at flush time.
     */
    @Override
    public boolean equals(Object other) {
        if (this == other) return true;
        if (!(other instanceof BookingSeat that)) return false;
        return Objects.equals(seatId, that.seatId)
                && Objects.equals(showtimeId, that.showtimeId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(seatId, showtimeId);
    }
}
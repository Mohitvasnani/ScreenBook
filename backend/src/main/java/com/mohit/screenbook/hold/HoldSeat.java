package com.mohit.screenbook.hold;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

import java.util.Objects;

/**
 * One seat inside a hold. @Embeddable, not @Entity: no identity of its own, nothing points at it,
 * and the primary key is (hold_id, seat_id). equals and hashCode are mandatory, because Hibernate
 * manages the collection by value equality.
 */
@Embeddable
public class HoldSeat {

    @Column(name = "seat_id", nullable = false, updatable = false)
    private Long seatId;

    /**
     * The parent's showtime, copied down so the availability query can filter without joining the
     * parent. The composite foreign key on (hold_id, showtime_id) keeps the copy honest.
     */
    @Column(name = "showtime_id", nullable = false, updatable = false)
    private Long showtimeId;

    /**
     * The price quoted for this seat, frozen at claim time. Confirm charges this rather than
     * recomputing, since occupancy can change the answer. Per seat rather than on the parent, so
     * the schema stays right if a hold ever spans tiers differently.
     */
    @Column(name = "price_minor", nullable = false, updatable = false)
    private int priceMinor;

    protected HoldSeat() {
        // Hibernate needs a no-arg constructor.
    }

    // Package-private: only SeatHold.claim builds one.
    static HoldSeat of(Long seatId, Long showtimeId, int priceMinor) {
        HoldSeat held = new HoldSeat();
        held.seatId = seatId;
        held.showtimeId = showtimeId;
        held.priceMinor = priceMinor;
        return held;
    }

    public Long getSeatId() {
        return seatId;
    }

    public int getPriceMinor() {
        return priceMinor;
    }

    // Package-private: callers should ask the hold.
    Long getShowtimeId() {
        return showtimeId;
    }

    /**
     * Identity is (seat, showtime), excluding price, as in BookingSeat.
     */
    @Override
    public boolean equals(Object other) {
        if (this == other) return true;
        if (!(other instanceof HoldSeat that)) return false;
        return Objects.equals(seatId, that.seatId)
                && Objects.equals(showtimeId, that.showtimeId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(seatId, showtimeId);
    }
}
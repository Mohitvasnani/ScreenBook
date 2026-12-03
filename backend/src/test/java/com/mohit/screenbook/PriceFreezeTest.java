package com.mohit.screenbook;

import com.mohit.screenbook.booking.BookingResponse;
import com.mohit.screenbook.booking.BookingService;
import com.mohit.screenbook.hold.HoldResponse;
import com.mohit.screenbook.hold.HoldService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The promise: the price quoted at hold is the price charged at booking. Not
 * @Transactional, like the other service-level tests.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@ActiveProfiles("test")
class PriceFreezeTest {

    /**
     * 5000 minor units: fifty rupees on the Indian ladder, large enough that rounding cannot hide
     * it.
     */
    private static final int BUMP = 5_000;

    @Autowired
    HoldService holds;

    @Autowired
    BookingService bookings;

    @Autowired
    JdbcClient jdbc;

    private record Seat(long showtimeId, long seatId, String hallClass, String tier,
                        String currency) {
    }

    /**
     * Holds a seat, changes the listed price underneath it, then confirms. Moving the price rather
     * than occupancy is deliberate: occupancy would need sixty seats across a dozen holds, and
     * mocking the clock would move the lead-time band for every test. It is also realistic, since
     * an earlier version re-read the view at confirm.
     */
    @Test
    @DisplayName("the price quoted at hold time is the price charged at booking")
    void quotedPriceIsTheChargedPrice() {
        Seat seat = someBookableSeat();

        HoldResponse held = holds.claim(seat.showtimeId(), List.of(seat.seatId()), null);
        int quoted = held.totalMinor();
        int listedWhenHeld = listedPriceOf(seat.seatId(), seat.showtimeId());

        try {
            bumpListedPrice(seat.currency(), seat.hallClass(), seat.tier(), BUMP);

            // Proves the change landed, or the test would pass even if nothing was frozen.
            assertEquals(listedWhenHeld + BUMP,
                    listedPriceOf(seat.seatId(), seat.showtimeId()),
                    "the listed price should have moved, or this test proves nothing");

            BookingResponse booked = bookings.confirm(held.holdId(), null, "price-freeze@example.com");

            assertEquals(quoted, booked.totalPaidMinor(),
                    "the booking must charge what the hold quoted, not today's price");
        } finally {
            // The Spring context is shared across test classes, so edited seed prices would leak
            // into later classes.
            bumpListedPrice(seat.currency(), seat.hallClass(), seat.tier(), -BUMP);
        }
    }

    /**
     * seat_availability inner joins the price table, so a hall class with a missing tier price
     * makes seats vanish rather than error, and the primary key cannot prevent that. Currency is in
     * the cross join since V17. Asking only whether some price exists would pass with the GBP half
     * missing. Cheapest guard, and it fails at build time.
     */
    @Test
    @DisplayName("every currency has a price for every hall class and tier")
    void everyHallClassAndTierHasAPrice() {
        List<String> missing = jdbc.sql("""
                        SELECT cu.code || ' ' || hc.code || '/' || t.code AS combination
                        FROM currency cu
                        CROSS JOIN hall_class hc
                        CROSS JOIN seat_tier t
                        LEFT JOIN hall_class_tier_price p
                               ON p.currency   = cu.code
                              AND p.hall_class = hc.code
                              AND p.tier       = t.code
                        WHERE p.price_minor IS NULL
                        ORDER BY cu.code, hc.sort_order, t.sort_order
                        """)
                .query(String.class)
                .list();

        assertTrue(missing.isEmpty(),
                "these combinations have no price, so their seats disappear "
                        + "from the seat map: " + missing);
    }

    /**
     * showtime_occupancy counts with correlated subqueries and seat_availability with a CASE per
     * seat. They agree today and only this test stops drift. Price depends on the first and the
     * customer sees the second.
     */
    @Test
    @DisplayName("showtime_occupancy agrees with the seat map it is derived from")
    void occupancyAgreesWithTheSeatMap() {
        // Make sure something is taken, or every count is zero and the comparison passes vacuously.
        Seat seat = someBookableSeat();
        holds.claim(seat.showtimeId(), List.of(seat.seatId()), null);

        int busyShowtimes = jdbc.sql(
                        "SELECT count(*) FROM showtime_occupancy WHERE seats_taken > 0")
                .query(Integer.class)
                .single();
        assertTrue(busyShowtimes > 0, "nothing is held, so this test would prove nothing");

        List<String> disagreements = jdbc.sql("""
                        SELECT occ.showtime_id
                               || ': view says ' || sa.taken || '/' || sa.total
                               || ', occupancy says ' || occ.seats_taken
                               || '/' || occ.seats_total          AS mismatch
                        FROM showtime_occupancy occ
                        JOIN (SELECT showtime_id,
                                     count(*)                                     AS total,
                                     count(*) FILTER (WHERE status <> 'AVAILABLE') AS taken
                              FROM seat_availability
                              GROUP BY showtime_id) sa
                          ON sa.showtime_id = occ.showtime_id
                        WHERE sa.total <> occ.seats_total
                           OR sa.taken <> occ.seats_taken
                        ORDER BY occ.showtime_id
                        """)
                .query(String.class)
                .list();

        assertTrue(disagreements.isEmpty(),
                "occupancy and the seat map must count the same seats: " + disagreements);
    }


    /**
     * An available seat in a screening that has not started, plus what decides its listed price.
     * Currency joined in V17, so hall class and tier no longer identify one row.
     */
    private Seat someBookableSeat() {
        return jdbc.sql("""
                        SELECT sa.showtime_id, sa.seat_id, sa.tier, sa.hall_class,
                               sa.currency
                        FROM seat_availability sa
                        JOIN showtime st ON st.id = sa.showtime_id
                        WHERE sa.status = 'AVAILABLE'
                          AND st.starts_at > now()
                        LIMIT 1
                        """)
                .query((rs, rowNum) -> new Seat(
                        rs.getLong("showtime_id"),
                        rs.getLong("seat_id"),
                        rs.getString("hall_class"),
                        rs.getString("tier"),
                        rs.getString("currency")))
                .single();
    }

    private int listedPriceOf(long seatId, long showtimeId) {
        return jdbc.sql("""
                        SELECT base_price_minor
                        FROM seat_availability
                        WHERE showtime_id = :showtimeId AND seat_id = :seatId
                        """)
                .param("showtimeId", showtimeId)
                .param("seatId", seatId)
                .query(Integer.class)
                .single();
    }

    /**
     * Asserts a row changed: an UPDATE matching nothing is a silent no-op. Scoped to one currency,
     * or the Indian and British prices move together and the other ladder stays edited for later
     * classes.
     */
    private void bumpListedPrice(String currency, String hallClass, String tier,
                                 int byMinor) {
        int updated = jdbc.sql("""
                        UPDATE hall_class_tier_price
                           SET price_minor = price_minor + :byMinor
                         WHERE currency = :currency
                           AND hall_class = :hallClass
                           AND tier = :tier
                        """)
                .param("byMinor", byMinor)
                .param("currency", currency)
                .param("hallClass", hallClass)
                .param("tier", tier)
                .update();

        assertEquals(1, updated,
                "no price row for %s %s and tier %s".formatted(currency, hallClass, tier));
    }
}
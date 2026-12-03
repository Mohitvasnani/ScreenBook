package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.common.NotFoundException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.List;

@Repository
public class SeatMapQuery {

    // base_price_minor is the listed price before any rule applies. Rules are applied between this
    // query and the response.
    private static final String SEAT_MAP = """
            SELECT seat_id, row_label, seat_number, status,
                   tier, tier_name, base_price_minor, currency
            FROM seat_availability
            WHERE showtime_id = :showtimeId
            ORDER BY row_label, seat_number
            """;

    private static final String SEATS_BY_ID = """
            SELECT seat_id, row_label, seat_number, status,
                   tier, tier_name, base_price_minor, currency
            FROM seat_availability
            WHERE showtime_id = :showtimeId
              AND seat_id IN (:seatIds)
            ORDER BY row_label, seat_number
            """;

    // The room's shape, read on its own rather than stored on seat_availability (repeated on every
    // row) or on ShowtimePricingInputs (aisles are not pricing). Both joins are primary key lookups
    // on a read-only path.
    private static final String SCREEN_LAYOUT = """
            SELECT sc.aisle_after AS aisle_after
            FROM showtime st
            JOIN screen sc ON sc.id = st.screen_id
            WHERE st.id = :showtimeId
            """;

    private static final String SHOWTIME_EXISTS =
            "SELECT exists(SELECT 1 FROM showtime WHERE id = :showtimeId)";

    private final JdbcClient jdbc;

    SeatMapQuery(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<SeatView> rowsFor(long showtimeId) {
        List<SeatView> seats = jdbc.sql(SEAT_MAP)
                .param("showtimeId", showtimeId)
                .query(SeatMapQuery::toSeatView)
                .list();

        // An empty list is ambiguous: no such showtime, or a screen with no seats. Only then is a
        // second query worth paying for.
        if (seats.isEmpty() && !showtimeExists(showtimeId)) {
            throw new NotFoundException("No showtime with id %d.".formatted(showtimeId));
        }
        return seats;
    }

    /**
     * The seat numbers after which the room has a gangway, as V18 wrote them. Raw positions, not
     * blocks. The 404 is unreachable from SeatMapService but stays because this method is public.
     */
    @Transactional(readOnly = true)
    public List<Integer> layoutFor(long showtimeId) {
        return jdbc.sql(SCREEN_LAYOUT)
                .param("showtimeId", showtimeId)
                .query((rs, rowNum) -> toAisles(rs.getArray("aisle_after")))
                .optional()
                .orElseThrow(() -> new NotFoundException(
                        "No showtime with id %d.".formatted(showtimeId)));
    }

    /**
     * Several seats with status and listed price in one query. No @Transactional on purpose: it
     * runs inside the claim transaction and must read what that transaction sees. Fewer rows than
     * ids means a seat not in this screen, which HoldService treats as a 404.
     */
    public List<SeatView> seatsByIds(long showtimeId, Collection<Long> seatIds) {
        return jdbc.sql(SEATS_BY_ID)
                .param("showtimeId", showtimeId)
                .param("seatIds", seatIds)
                .query(SeatMapQuery::toSeatView)
                .list();
    }

    // One row mapper for all three queries.
    private static SeatView toSeatView(java.sql.ResultSet rs, int rowNum)
            throws java.sql.SQLException {
        return new SeatView(
                rs.getLong("seat_id"),
                rs.getString("row_label"),
                rs.getInt("seat_number"),
                SeatStatus.valueOf(rs.getString("status")),
                rs.getString("tier"),
                rs.getString("tier_name"),
                rs.getInt("base_price_minor"),
                rs.getString("currency"));
    }

    // A Postgres int[] arrives as a java.sql.Array whose getArray returns Object, so the cast is
    // unavoidable. Null elements throw rather than render a room with no aisles.
    private static List<Integer> toAisles(java.sql.Array array)
            throws java.sql.SQLException {
        return List.of((Integer[]) array.getArray());
    }

    private boolean showtimeExists(long showtimeId) {
        return Boolean.TRUE.equals(jdbc.sql(SHOWTIME_EXISTS)
                .param("showtimeId", showtimeId)
                .query(Boolean.class)
                .single());
    }
}
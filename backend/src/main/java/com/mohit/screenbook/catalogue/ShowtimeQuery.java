package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.common.NotFoundException;
import com.mohit.screenbook.pricing.ScreeningFacts;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.time.ZoneOffset;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

/**
 * The read side, in plain SQL because these are joins across four tables that match no entity.
 * Pricing is applied above, in the services, since it depends on the clock and occupancy.
 */
@Repository
public class ShowtimeQuery {

    // Shared by the listing and the single read, so one row mapper reads both.
    // base_from_price_minor is the cheapest listed seat, and its subquery must filter on currency
    // or min() mixes pounds and rupees. currency and cinema_id come from the cinema. seats_taken
    // comes from showtime_occupancy, which has one definition shared with pricing.
    private static final String SELECT_SHOWTIME = """
            SELECT st.id              AS id,
                   ci.id              AS cinema_id,
                   f.title            AS film_title,
                   sc.name            AS screen_name,
                   st.starts_at       AS starts_at,
                   f.runtime_minutes  AS runtime_minutes,
                   f.released_on      AS released_on,
                   f.poster_path      AS poster_path,
                   ci.currency        AS currency,
                   ci.timezone        AS timezone,

                   (SELECT min(p.price_minor)
                      FROM hall_class_tier_price p
                     WHERE p.currency   = ci.currency
                       AND p.hall_class = sc.hall_class)   AS base_from_price_minor,

                   occ.seats_taken                         AS seats_taken,
                   occ.seats_total                         AS seats_total

            FROM showtime st
            JOIN film   f   ON f.id  = st.film_id
            JOIN screen sc  ON sc.id = st.screen_id
            JOIN cinema ci  ON ci.id = sc.cinema_id
            JOIN showtime_occupancy occ ON occ.showtime_id = st.id
            """;

    // Filters on sc.cinema_id, the leading column of screen_unique_in_cinema, so it is an index
    // lookup.
    private static final String UPCOMING = SELECT_SHOWTIME + """
            WHERE sc.cinema_id  = :cinemaId
              AND st.starts_at  > now()
            ORDER BY st.starts_at
            LIMIT :limit
            """;

    // No starts_at filter, unlike the listing: a confirmation page opened after the film started
    // must still render. Whether it can be booked is the hold endpoint's answer.
    private static final String ONE = SELECT_SHOWTIME + """
            WHERE st.id = :showtimeId
            """;

    // seats_taken excludes the seats being claimed, because the view still reports them AVAILABLE,
    // so your own request never inflates your own price. INNER JOIN on film because
    // showtime.film_id is NOT NULL. No poster_path: a column read inside the claim transaction has
    // to earn its place.
    private static final String PRICING_INPUTS = """
            SELECT occ.seats_taken  AS seats_taken,
                   occ.seats_total  AS seats_total,
                   st.starts_at     AS starts_at,
                   ci.timezone      AS timezone,
                   f.released_on    AS released_on
            FROM showtime st
            JOIN showtime_occupancy occ ON occ.showtime_id = st.id
            JOIN screen sc  ON sc.id = st.screen_id
            JOIN cinema ci  ON ci.id = sc.cinema_id
            JOIN film   f   ON f.id  = st.film_id
            WHERE st.id = :showtimeId
            """;

    // One row per screening, with the minimum taken in Java, because SQL min() sees only the base
    // price before the five rules. One per screening is enough since the rules are screening-level.
    // Filtered on cinema ids, not a radius, so the spheroid flag lives in one place. IN
    // (:cinemaIds) gives one plan per list size, which is fine at this size. The window comes in as
    // two instants so one injected Clock decides both pricing and window. No ORDER BY, since rows
    // are folded to a minimum.
    private static final String CHEAPEST_IN_WINDOW = """
            SELECT sc.cinema_id     AS cinema_id,
                   st.starts_at     AS starts_at,
                   ci.timezone      AS timezone,
                   f.released_on    AS released_on,
                   occ.seats_taken  AS seats_taken,
                   occ.seats_total  AS seats_total,

                   (SELECT min(p.price_minor)
                      FROM hall_class_tier_price p
                     WHERE p.currency   = ci.currency
                       AND p.hall_class = sc.hall_class)  AS base_from_price_minor

            FROM showtime st
            JOIN screen sc  ON sc.id = st.screen_id
            JOIN cinema ci  ON ci.id = sc.cinema_id
            JOIN film   f   ON f.id  = st.film_id
            JOIN showtime_occupancy occ ON occ.showtime_id = st.id
            WHERE sc.cinema_id IN (:cinemaIds)
              AND st.starts_at >  :from
              AND st.starts_at <= :until
            """;

    // One calendar day at one cinema, still ahead of now. The day arrives as two instants worked
    // out in Java from the cinema's zone, so the zone rule lives in one place. Half open, so a
    // 00:00 screening belongs to one day.
    private static final String ON_DAY = SELECT_SHOWTIME + """
            WHERE sc.cinema_id  = :cinemaId
              AND st.starts_at  > :now
              AND st.starts_at >= :dayStart
              AND st.starts_at <  :dayEnd
            ORDER BY st.starts_at
            LIMIT :limit
            """;

    // Grouped in SQL because the count per day is the answer. The zone is applied to the column
    // with AT TIME ZONE, then cast to date.
    private static final String DAYS = """
            SELECT CAST(st.starts_at AT TIME ZONE CAST(:zone AS text) AS date) AS day,
                   count(*)                                                   AS showtimes
            FROM showtime st
            JOIN screen sc ON sc.id = st.screen_id
            WHERE sc.cinema_id = :cinemaId
              AND st.starts_at > :now
            GROUP BY 1
            ORDER BY 1
            """;

    private static final String CINEMA_ZONE =
            "SELECT timezone FROM cinema WHERE id = :cinemaId";

    private static final String CINEMA_EXISTS =
            "SELECT exists(SELECT 1 FROM cinema WHERE id = :cinemaId)";

    private final JdbcClient jdbc;

    ShowtimeQuery(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<ShowtimeRow> upcomingRows(long cinemaId, int limit) {
        List<ShowtimeRow> rows = jdbc.sql(UPCOMING)
                .param("cinemaId", cinemaId)
                .param("limit", limit)
                .query(ShowtimeQuery::toRow)
                .list();

        // Same shape as SeatMapQuery.rowsFor: empty is ambiguous, so a second query runs only then.
        if (rows.isEmpty() && !cinemaExists(cinemaId)) {
            throw new NotFoundException("No cinema with id %d.".formatted(cinemaId));
        }
        return rows;
    }

    /**
     * The cinema's timezone, which doubles as the existence check: no cinema, no zone, so a 404.
     */
    @Transactional(readOnly = true)
    public ZoneId cinemaZone(long cinemaId) {
        return jdbc.sql(CINEMA_ZONE)
                .param("cinemaId", cinemaId)
                .query(String.class)
                .optional()
                .map(ZoneId::of)
                .orElseThrow(() -> new NotFoundException(
                        "No cinema with id %d.".formatted(cinemaId)));
    }

    /**
     * Screenings in [dayStart, dayEnd) still ahead of now. Empty is a real answer, since the caller
     * already proved the cinema exists. OffsetDateTime, never Instant: see cheapestInWindow.
     */
    @Transactional(readOnly = true)
    public List<ShowtimeRow> rowsOnDay(long cinemaId, Instant now,
                                       Instant dayStart, Instant dayEnd, int limit) {
        return jdbc.sql(ON_DAY)
                .param("cinemaId", cinemaId)
                .param("now", now.atOffset(ZoneOffset.UTC))
                .param("dayStart", dayStart.atOffset(ZoneOffset.UTC))
                .param("dayEnd", dayEnd.atOffset(ZoneOffset.UTC))
                .param("limit", limit)
                .query(ShowtimeQuery::toRow)
                .list();
    }

    @Transactional(readOnly = true)
    public List<ShowtimeDay> daysFrom(long cinemaId, Instant now, ZoneId zone) {
        return jdbc.sql(DAYS)
                .param("cinemaId", cinemaId)
                .param("now", now.atOffset(ZoneOffset.UTC))
                .param("zone", zone.getId())
                .query((rs, rowNum) -> new ShowtimeDay(
                        rs.getObject("day", LocalDate.class),
                        rs.getInt("showtimes")))
                .list();
    }

    @Transactional(readOnly = true)
    public ShowtimeRow oneRow(long showtimeId) {
        return jdbc.sql(ONE)
                .param("showtimeId", showtimeId)
                .query(ShowtimeQuery::toRow)
                .optional()
                .orElseThrow(() -> new NotFoundException(
                        "No showtime with id %d.".formatted(showtimeId)));
    }

    private boolean cinemaExists(long cinemaId) {
        return jdbc.sql(CINEMA_EXISTS)
                .param("cinemaId", cinemaId)
                .query(Boolean.class)
                .single();
    }

    /**
     * No @Transactional, for the same reason as SeatMapQuery.seatsByIds: it runs inside the claim
     * transaction and must see what that transaction sees.
     */
    public ShowtimePricingInputs pricingInputsFor(long showtimeId) {
        return jdbc.sql(PRICING_INPUTS)
                .param("showtimeId", showtimeId)
                .query((rs, rowNum) -> new ShowtimePricingInputs(
                        rs.getInt("seats_taken"),
                        rs.getInt("seats_total"),
                        rs.getObject("starts_at", OffsetDateTime.class).toInstant(),
                        ZoneId.of(rs.getString("timezone")),
                        rs.getObject("released_on", LocalDate.class)))
                .optional()
                .orElseThrow(() -> new NotFoundException(
                        "No showtime with id %d.".formatted(showtimeId)));
    }

    /**
     * Every screening at these cinemas in the window, with the pricing inputs. An empty id list
     * returns early because IN () is a syntax error in Postgres.
     */
    @Transactional(readOnly = true)
    public List<FromPriceRow> cheapestInWindow(List<Long> cinemaIds,
                                               Instant from,
                                               Instant until) {
        if (cinemaIds.isEmpty()) {
            return List.of();
        }

        return jdbc.sql(CHEAPEST_IN_WINDOW)
                .param("cinemaIds", cinemaIds)
                // OffsetDateTime, not Instant, as in RefreshTokens: the driver will not infer a SQL
                // type for an Instant. UTC is what timestamptz stores anyway.
                .param("from", from.atOffset(ZoneOffset.UTC))
                .param("until", until.atOffset(ZoneOffset.UTC))
                .query((rs, rowNum) -> new FromPriceRow(
                        rs.getLong("cinema_id"),
                        rs.getInt("base_from_price_minor"),
                        new ScreeningFacts(
                                rs.getInt("seats_taken"),
                                rs.getInt("seats_total"),
                                rs.getObject("starts_at", OffsetDateTime.class).toInstant(),
                                ZoneId.of(rs.getString("timezone")),
                                rs.getObject("released_on", LocalDate.class))))
                .list();
    }

    private static ShowtimeRow toRow(ResultSet rs, int rowNum) throws SQLException {
        return new ShowtimeRow(
                rs.getLong("id"),
                rs.getLong("cinema_id"),
                rs.getString("film_title"),
                rs.getString("screen_name"),
                rs.getObject("starts_at", OffsetDateTime.class).toInstant(),
                ZoneId.of(rs.getString("timezone")),
                rs.getInt("runtime_minutes"),
                rs.getInt("base_from_price_minor"),
                rs.getString("currency"),
                rs.getInt("seats_taken"),
                rs.getInt("seats_total"),
                rs.getObject("released_on", LocalDate.class),
                rs.getString("poster_path"));
    }
}
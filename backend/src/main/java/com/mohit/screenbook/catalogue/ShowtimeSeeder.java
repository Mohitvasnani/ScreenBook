package com.mohit.screenbook.catalogue;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalTime;
import java.util.stream.Collectors;

/**
 * Keeps the demo stocked with screenings. A migration runs once, so V13's week of data ran dry
 * after a week. This states the target instead: every screen has screenings for the next N days, at
 * its cinema's local times, from films released in that cinema's country, none in the past. It
 * converges on every startup, so idempotency comes free. Its own bean so tests can call it while
 * startup seeding is off.
 */
@Component
public class ShowtimeSeeder {

    // One statement rather than a loop: roughly 6,700 inserts as round trips would redo what
    // Postgres already knows. AT TIME ZONE takes ci.timezone, a column, so each screening is
    // scheduled on its own cinema's clock. The film subquery is a ring per country: row_number and
    // count(*) share one PARTITION BY region, so numbering restarts per country and the modulo
    // stays inside it. Without the partition both would run across the world. A country with no
    // film_region rows gets no partition, so there is no division by zero. film is not joined:
    // film_region.film_id is all the insert needs and its foreign key already guarantees it exists.
    // The ring position uses screen and day, not slot, so a screen shows one film across its four
    // slots, as a cinema does. The stagger is a function of screen id, so reruns produce the same
    // times and ON CONFLICT recognises existing rows. starts_at > now() makes the window roll. CAST
    // rather than :: because named parameters already use the colon.
    private static final String INSERT = """
            INSERT INTO showtime (film_id, screen_id, starts_at)
            SELECT f.film_id, c.screen_id, c.starts_at
            FROM (
                    SELECT sc.id      AS screen_id,
                           ci.country AS country,

                           (CAST(now() AT TIME ZONE ci.timezone AS date)
                                + d.n
                                + slot.time_of_day
                                + (sc.id % 4) * interval '5 minutes')
                             AT TIME ZONE ci.timezone        AS starts_at,

                           sc.id + d.n                       AS ring_pos

                    FROM screen sc
                    JOIN cinema ci ON ci.id = sc.cinema_id
                    CROSS JOIN generate_series(0, :lastDay) AS d(n)
                    CROSS JOIN unnest(CAST(string_to_array(:slots, ',') AS time[]))
                                                            AS slot(time_of_day)
                 ) c
            JOIN (
                    SELECT fr.region,
                           fr.film_id,
                           row_number() OVER (PARTITION BY fr.region
                                              ORDER BY fr.film_id) - 1 AS n,
                           count(*)     OVER (PARTITION BY fr.region)  AS total
                    FROM film_region fr
                 ) f ON  f.region = c.country
                     AND f.n      = c.ring_pos % f.total
            WHERE c.starts_at > now()
            ON CONFLICT (screen_id, starts_at) DO NOTHING
            """;

    // Housekeeping: without it the table grows by about a thousand rows a day, and every query
    // filters on starts_at > now() anyway. The three NOT EXISTS clauses are V13's: a screening
    // someone booked a seat at is their record, so it stays. make_interval is safe here because a
    // bound Integer arrives as int4.
    private static final String PRUNE = """
            DELETE FROM showtime st
            WHERE st.starts_at < now() - make_interval(days => :keepPastDays)
              AND NOT EXISTS (SELECT 1 FROM booking   b  WHERE b.showtime_id  = st.id)
              AND NOT EXISTS (SELECT 1 FROM seat_hold h  WHERE h.showtime_id  = st.id)
              AND NOT EXISTS (SELECT 1 FROM hold_seat hs WHERE hs.showtime_id = st.id)
            """;

    private final JdbcClient jdbc;
    private final SeedProperties properties;

    ShowtimeSeeder(JdbcClient jdbc, SeedProperties properties) {
        this.jdbc = jdbc;
        this.properties = properties;
    }

    /**
     * One transaction: if the prune fails the insert goes with it, so there is no half-applied
     * state.
     */
    @Transactional
    public Result seed() {
        int inserted = jdbc.sql(INSERT)
                .param("lastDay", properties.days() - 1)
                .param("slots", slotList())
                .update();

        int pruned = jdbc.sql(PRUNE)
                .param("keepPastDays", properties.keepPastDays())
                .update();

        return new Result(inserted, pruned);
    }

    /**
     * The slots as "10:30,13:40", which string_to_array splits and the cast turns into time[]. A
     * plain String binds without driver array handling.
     */
    private String slotList() {
        return properties.slots().stream()
                .map(LocalTime::toString)
                .collect(Collectors.joining(","));
    }

    public record Result(int inserted, int pruned) {
    }
}
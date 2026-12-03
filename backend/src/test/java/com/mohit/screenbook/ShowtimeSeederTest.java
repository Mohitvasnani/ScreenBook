package com.mohit.screenbook;

import com.mohit.screenbook.catalogue.SeedProperties;
import com.mohit.screenbook.catalogue.ShowtimeSeeder;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;
import java.util.List;
import java.time.LocalTime;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The seeder does not run at startup in tests, so these call it directly. @Transactional here,
 * unlike other integration tests: nothing opens its own transaction, so the roughly 6,700 rows roll
 * back. Otherwise the first test would leave a million rows in seat_availability for every later
 * class.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class ShowtimeSeederTest {

    @Autowired
    ShowtimeSeeder seeder;

    @Autowired
    SeedProperties properties;

    @Autowired
    JdbcClient jdbc;

    /**
     * The design rests on this: it has to be safe to run on every boot, forever.
     */
    @Test
    @DisplayName("a second run creates nothing")
    void isIdempotent() {
        ShowtimeSeeder.Result first = seeder.seed();
        ShowtimeSeeder.Result second = seeder.seed();

        assertTrue(first.inserted() > 0,
                "the first run seeded nothing, so the second proves nothing");
        assertEquals(0, second.inserted(),
                "the second run created screenings that already existed");
    }

    /**
     * A past screening is a row nobody can book and no endpoint lists. V13 avoided them for the
     * same reason; they also make tests nondeterministic.
     */
    @Test
    @DisplayName("nothing is seeded into the past")
    void seedsOnlyTheFuture() {
        long before = highestShowtimeId();

        seeder.seed();

        long inThePast = jdbc.sql("""
                        SELECT count(*) FROM showtime
                        WHERE id > :before AND starts_at <= now()
                        """)
                .param("before", before)
                .query(Long.class)
                .single();

        assertEquals(0, inThePast, "the seeder created screenings that have already started");
    }

    /**
     * Would fail if the zone were hardcoded. Each seeded screening in its cinema's zone must land
     * in the 20 minute window after a configured slot (20 because the stagger is at most 15). With
     * one global Asia/Kolkata, every UK screening would read 16:00 for a 10:30 slot. Scoped to rows
     * this test created, since V13's predate the slot list.
     */
    @Test
    @DisplayName("every screening lands on a slot in its own cinema's local time")
    void usesEachCinemasOwnClock() {
        long before = highestShowtimeId();

        seeder.seed();

        long offSchedule = jdbc.sql("""
                        SELECT count(*)
                        FROM showtime st
                        JOIN screen sc ON sc.id = st.screen_id
                        JOIN cinema ci ON ci.id = sc.cinema_id
                        WHERE st.id > :before
                          AND NOT EXISTS (
                              SELECT 1
                              FROM unnest(CAST(string_to_array(:slots, ',') AS time[])) AS s(t)
                              WHERE CAST(st.starts_at AT TIME ZONE ci.timezone AS time) >= s.t
                                AND CAST(st.starts_at AT TIME ZONE ci.timezone AS time)
                                      < s.t + interval '20 minutes'
                          )
                        """)
                .param("before", before)
                .param("slots", slotList())
                .query(Long.class)
                .single();

        assertEquals(0, offSchedule,
                "screenings landed at a local time that is not one of the configured slots");
    }

    /**
     * The per-country ring rule, and the only test that separates the partitioned ring from the global one.
     * Scoped to rows this run created, since V4 and V13 predate film_region. The inserted() guard
     * matters: without it a seeder that inserts nothing passes.
     */
    @Test
    @DisplayName("no cinema schedules a film with no release in its own country")
    void schedulesOnlyLocalReleases() {
        long before = highestShowtimeId();

        ShowtimeSeeder.Result result = seeder.seed();

        assertTrue(result.inserted() > 0,
                "nothing was seeded, so this proves nothing");

        long foreign = jdbc.sql("""
                        SELECT count(*)
                        FROM showtime st
                        JOIN screen sc ON sc.id = st.screen_id
                        JOIN cinema ci ON ci.id = sc.cinema_id
                        WHERE st.id > :before
                          AND NOT EXISTS (
                              SELECT 1
                              FROM film_region fr
                              WHERE fr.film_id = st.film_id
                                AND fr.region  = ci.country
                          )
                        """)
                .param("before", before)
                .query(Long.class)
                .single();

        assertEquals(0, foreign,
                "a cinema scheduled a film with no release in its country");
    }

    /**
     * Stops the test above passing because one market is empty.
     */
    @Test
    @DisplayName("both markets get screenings")
    void seedsBothMarkets() {
        long before = highestShowtimeId();

        seeder.seed();

        List<String> countries = jdbc.sql("""
                        SELECT DISTINCT ci.country
                        FROM showtime st
                        JOIN screen sc ON sc.id = st.screen_id
                        JOIN cinema ci ON ci.id = sc.cinema_id
                        WHERE st.id > :before
                        ORDER BY ci.country
                        """)
                .param("before", before)
                .query(String.class)
                .list();

        assertEquals(List.of("GB", "IN"), countries,
                "one of the two markets seeded nothing");
    }

    private long highestShowtimeId() {
        return jdbc.sql("SELECT coalesce(max(id), 0) FROM showtime")
                .query(Long.class)
                .single();
    }

    private String slotList() {
        return properties.slots().stream()
                .map(LocalTime::toString)
                .collect(Collectors.joining(","));
    }
}
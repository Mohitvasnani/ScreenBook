package com.mohit.screenbook;

import com.mohit.screenbook.catalogue.ShowtimeDay;
import com.mohit.screenbook.catalogue.ShowtimeListService;
import com.mohit.screenbook.catalogue.ShowtimeSummary;
import com.mohit.screenbook.common.NotFoundException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The listing is scoped to one cinema. Read-only, so no @Transactional. Data comes from migrations:
 * V13 seeds a week of screenings and V18 attaches V3's four screens to Cinepolis Jaipur, so in a
 * fresh container exactly one cinema has screenings and the other 129 have none.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@ActiveProfiles("test")
class ShowtimeListingTest {

    @Autowired
    ShowtimeListService showtimes;

    @Autowired
    JdbcClient jdbc;

    /**
     * Before the parameter, this returned the twelve soonest screenings anywhere, which with the
     * seeder on meant four buildings in two countries.
     */
    @Test
    @DisplayName("a listing contains only the screenings at the cinema asked for")
    void isScopedToOneCinema() {
        long cinemaId = cinemaId("Cinepolis", "Jaipur");

        List<ShowtimeSummary> listing = showtimes.upcoming(cinemaId, 12);

        assertFalse(listing.isEmpty(),
                "Cinepolis has V13's screenings, so an empty listing means the filter is wrong");
        assertTrue(listing.stream().allMatch(summary -> summary.cinemaId() == cinemaId),
                "a row reported a cinema other than the one asked for");

        // Screen ids are the check, since names are the same everywhere (Screen 1 to 4) and would
        // not prove scoping.
        List<Long> screenIdsHere = jdbc.sql("SELECT id FROM screen WHERE cinema_id = :cinemaId")
                .param("cinemaId", cinemaId)
                .query(Long.class)
                .list();

        List<Long> screenIdsListed = jdbc.sql("""
                        SELECT DISTINCT st.screen_id
                        FROM showtime st
                        WHERE st.id IN (:ids)
                        """)
                .param("ids", listing.stream().map(ShowtimeSummary::id).toList())
                .query(Long.class)
                .list();

        assertTrue(screenIdsHere.containsAll(screenIdsListed),
                "the listing included a screening on a screen at another cinema");
    }

    /**
     * The currency bug that recurred during development. An Indian cinema's prices must come off the INR
     * ladder, whose cheapest row is 20000 paise against 900 pence, so a wrong join shows in the
     * number.
     */
    @Test
    @DisplayName("an Indian cinema is priced in rupees")
    void pricesInTheCinemasOwnCurrency() {
        List<ShowtimeSummary> listing = showtimes.upcoming(cinemaId("Cinepolis", "Jaipur"), 12);

        assertTrue(listing.stream().allMatch(s -> "INR".equals(s.currency())),
                "a Jaipur screening was listed in a currency that is not INR");
        assertTrue(listing.stream().allMatch(s -> s.basePriceMinor() >= 20_000),
                "a base price below the cheapest INR row means the price join picked up GBP");
    }

    @Test
    @DisplayName("the listing is ordered by start time, soonest first")
    void isOrderedByStartTime() {
        List<ShowtimeSummary> listing = showtimes.upcoming(cinemaId("Cinepolis", "Jaipur"), 12);

        Instant now = Instant.now();
        for (int i = 0; i < listing.size(); i++) {
            assertTrue(listing.get(i).startsAt().isAfter(now),
                    "a screening that has already started was listed");
            if (i > 0) {
                assertFalse(listing.get(i).startsAt().isBefore(listing.get(i - 1).startsAt()),
                        "the listing is out of order at position " + i);
            }
        }
    }

    /**
     * Why the 404 is worth its extra query: a real cinema with nothing on is an empty list, and
     * only the second query tells the two apart. Found by NOT EXISTS, not by name, so it cannot
     * pass vacuously or break on ingestion. It used to ask for Odeon in Liverpool, which V25 turned
     * into three cinemas.
     */
    @Test
    @DisplayName("a real cinema with no screenings is an empty list, not a 404")
    void emptyIsNotMissing() {
        long emptyCinema = jdbc.sql("""
                        SELECT ci.id
                        FROM cinema ci
                        WHERE NOT EXISTS (
                                  SELECT 1
                                  FROM showtime st
                                  JOIN screen sc ON sc.id = st.screen_id
                                  WHERE sc.cinema_id = ci.id)
                        ORDER BY ci.id
                        LIMIT 1
                        """)
                .query(Long.class)
                .optional()
                .orElseThrow(() -> new AssertionError(
                        "every cinema has a screening, so the empty branch has nothing to test with"));

        assertEquals(List.of(), showtimes.upcoming(emptyCinema, 12));
    }
    @Test
    @DisplayName("a cinema that does not exist is a 404")
    void unknownCinemaIsNotFound() {
        assertThrows(NotFoundException.class, () -> showtimes.upcoming(-1L, 12));
    }

    /**
     * The single read and the listing must describe the same screening, since a customer moves
     * between those pages in one click. Field by field, because priceMinor depends on the clock and
     * a test that fails once a year at 06:00 is worse than one that checks what it means to.
     */
    @Test
    @DisplayName("a screening read on its own matches the same screening in a listing")
    void oneAgreesWithTheListing() {
        long cinemaId = cinemaId("Cinepolis", "Jaipur");
        List<ShowtimeSummary> listing = showtimes.upcoming(cinemaId, 12);
        assertFalse(listing.isEmpty());

        ShowtimeSummary inListing = listing.getFirst();
        ShowtimeSummary alone = showtimes.one(inListing.id());

        assertEquals(inListing.id(), alone.id());
        assertEquals(inListing.cinemaId(), alone.cinemaId());
        assertEquals(inListing.filmTitle(), alone.filmTitle());
        assertEquals(inListing.screenName(), alone.screenName());
        assertEquals(inListing.startsAt(), alone.startsAt());
        assertEquals(inListing.currency(), alone.currency());
        assertEquals(inListing.basePriceMinor(), alone.basePriceMinor());
        assertEquals(inListing.seatsTotal(), alone.seatsTotal());
    }

    @Test
    @DisplayName("a screening that does not exist is a 404")
    void unknownShowtimeIsNotFound() {
        assertThrows(NotFoundException.class, () -> showtimes.one(-1L));
    }

    /**
     * A day means that calendar day on the cinema's wall clock. Jaipur is UTC+5:30, so a 00:30
     * screening is the 5th there while still the 4th in UTC. Rows are converted back into the
     * cinema's zone. The last day, not the first, since today's list shrinks as slots pass.
     */
    @Test
    @DisplayName("a day lists exactly the screenings on that date at the cinema")
    void aDayIsTheCinemasCalendarDay() {
        long cinemaId = cinemaId("Cinepolis", "Jaipur");
        ZoneId jaipur = ZoneId.of("Asia/Kolkata");

        List<ShowtimeDay> days = showtimes.days(cinemaId);
        assertFalse(days.isEmpty(), "the seeder keeps screenings ahead, so some day has something on");

        ShowtimeDay last = days.getLast();
        List<ShowtimeSummary> onThatDay = showtimes.onDay(cinemaId, last.date(), 80);

        assertEquals(last.showtimes(), onThatDay.size(),
                "the strip's count and the day's listing disagree");
        assertTrue(onThatDay.stream().allMatch(
                        s -> s.startsAt().atZone(jaipur).toLocalDate().equals(last.date())),
                "a screening on another date was listed under this one");
    }

    @Test
    @DisplayName("the days are in order and none is in the past")
    void daysAreOrderedAndAhead() {
        List<ShowtimeDay> days = showtimes.days(cinemaId("Cinepolis", "Jaipur"));

        LocalDate today = LocalDate.now(ZoneId.of("Asia/Kolkata"));
        for (int i = 0; i < days.size(); i++) {
            assertFalse(days.get(i).date().isBefore(today), "a past day was offered");
            if (i > 0) {
                assertTrue(days.get(i).date().isAfter(days.get(i - 1).date()),
                        "days are out of order or repeated at position " + i);
            }
        }
    }

    @Test
    @DisplayName("a day in the past is an empty list, not an error")
    void aPastDayIsEmpty() {
        assertEquals(List.of(),
                showtimes.onDay(cinemaId("Cinepolis", "Jaipur"), LocalDate.of(2020, 1, 1), 80));
    }

    @Test
    @DisplayName("the day queries 404 for a cinema that does not exist")
    void dayQueriesNeedARealCinema() {
        assertThrows(NotFoundException.class, () -> showtimes.days(-1L));
        assertThrows(NotFoundException.class,
                () -> showtimes.onDay(-1L, LocalDate.of(2026, 12, 5), 80));
    }

    private long cinemaId(String name, String city) {
        return jdbc.sql("SELECT id FROM cinema WHERE name = :name AND city = :city")
                .param("name", name)
                .param("city", city)
                .query(Long.class)
                .single();
    }
}
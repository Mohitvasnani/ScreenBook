package com.mohit.screenbook;

import com.mohit.screenbook.catalogue.*;
import com.mohit.screenbook.common.NotFoundException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;

import com.mohit.screenbook.pricing.PricingRules;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * The geography, which has no other check. Cinema rows come from V18, so the data is the same on
 * every machine.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@ActiveProfiles("test")
class NearestCinemaTest {

    /**
     * Lime Street station.
     */
    private static final double LIME_STREET_LAT = 53.4078;
    private static final double LIME_STREET_LON = -2.9777;

    @Autowired
    CinemaQuery cinemas;

    @Autowired
    JdbcClient jdbc;
    @Autowired
    CinemaController controller;

    @Autowired
    ShowtimeQuery showtimes;

    @Autowired
    PricingRules pricing;

    @Autowired
    Clock clock;

    @Value("${screenbook.cinemas.from-price-window-hours}")
    int fromPriceWindowHours;

    @Value("${screenbook.cinemas.within-max-metres}")
    int withinMax;

    /**
     * Catches a sphere against spheroid mismatch. ORDER BY uses KNN (<->, sphere) and the distance
     * column uses ST_Distance (spheroid by default), so a list could show 2,411m above 2,409m.
     * CinemaQuery passes use_spheroid false to keep one model.
     */
    @Test
    @DisplayName("the nearest list is ordered by the distance it reports")
    void orderingAgreesWithTheDistances() {
        List<NearestCinema> near = cinemas.nearest(LIME_STREET_LAT, LIME_STREET_LON, 5);

        assertEquals(5, near.size(), "there are 130 cinemas, so five were asked for and five expected");
        for (int i = 1; i < near.size(); i++) {
            assertTrue(near.get(i - 1).distanceMetres() <= near.get(i).distanceMetres(),
                    "distances are not ascending at position " + i
                            + ": the ordering and the reported distance use different models");
        }
    }

    /**
     * The reason UK cinemas were added: from Liverpool an India-only dataset returns nothing within
     * 7,000km.
     */
    @Test
    @DisplayName("from Lime Street the nearest cinemas are in Liverpool")
    void findsTheLocalOnes() {
        List<NearestCinema> near = cinemas.nearest(LIME_STREET_LAT, LIME_STREET_LON, 3);

        assertTrue(near.stream().allMatch(c -> "Liverpool".equals(c.city())),
                "the three nearest to Lime Street were not all Liverpool cinemas");
        assertTrue(near.getFirst().distanceMetres() < 2_000,
                "the nearest cinema to Lime Street should be walking distance, got "
                        + near.getFirst().distanceMetres() + "m");
    }

    /**
     * ST_MakePoint takes (lon, lat), while ST_Y is latitude and ST_X longitude. A swap hides on one
     * city's map; here it would report latitude -2.98, in the Atlantic.
     */
    @Test
    @DisplayName("latitude and longitude are not swapped")
    void coordinatesComeBackTheRightWayRound() {
        CinemaDetail everyman = cinemas.detail(cinemaId("Everyman", "Liverpool"));

        assertTrue(everyman.latitude() > 53 && everyman.latitude() < 54,
                "latitude was " + everyman.latitude() + ", expected about 53.4");
        assertTrue(everyman.longitude() > -3.1 && everyman.longitude() < -2.9,
                "longitude was " + everyman.longitude() + ", expected about -2.99");
    }

    /**
     * The duplicate-row bug, aimed at the new query: a LEFT JOIN to screen with a bad GROUP BY
     * turns a four-screen multiplex into four rows.
     */
    @Test
    @DisplayName("the map list has one row per cinema")
    void oneRowPerCinema() {
        List<CinemaSummary> all = cinemas.all();

        long cinemaRows = jdbc.sql("SELECT count(*) FROM cinema").query(Long.class).single();

        assertEquals(cinemaRows, all.size(),
                "the list and the table disagree, so the join duplicated or dropped cinemas");
        assertEquals(all.size(), all.stream().map(CinemaSummary::id).distinct().count(),
                "the same cinema appeared more than once");
    }

    /**
     * Four, not seven: V18 reassigned V3's four screens to Cinepolis, and the generated-screens
     * insert skips any cinema that already has one.
     */
    @Test
    @DisplayName("the screen count is the cinema's own screens")
    void countsScreens() {
        CinemaDetail cinepolis = cinemas.detail(cinemaId("Cinepolis", "Jaipur"));

        assertEquals(4, cinepolis.screenCount());
        assertEquals("INR", cinepolis.currency());
        assertEquals("Asia/Kolkata", cinepolis.timezone());
    }

    @Test
    @DisplayName("a cinema that does not exist is a 404")
    void unknownCinemaIsNotFound() {
        assertThrows(NotFoundException.class, () -> cinemas.detail(-1L));
    }

    /**
     * A fixture by name, with the uniqueness asserted. V24 made (osm_type, osm_id) the identity and
     * dropped UNIQUE (city, name), since London has ten Everymans. .single() would fail with an
     * unhelpful exception, so this fails with the count. Cinepolis in Jaipur and Everyman in
     * Liverpool are unique today by luck, not constraint.
     */
    private long cinemaId(String name, String city) {
        List<Long> ids = jdbc.sql("""
                        SELECT id FROM cinema
                        WHERE name = :name AND city = :city
                        ORDER BY id
                        """)
                .param("name", name)
                .param("city", city)
                .query(Long.class)
                .list();

        assertEquals(1, ids.size(), """
                %d cinemas are called %s in %s, so a name and a city no longer identify one. \
                V24 made (osm_type, osm_id) the identity: pin this fixture by OSM id instead.\
                """.formatted(ids.size(), name, city));

        return ids.getFirst();
    }

    /**
     * The boundary, and why ST_DWithin needs use_spheroid. The radius comes from the third nearest
     * cinema's own distance, so the test calibrates to V18's data. One metre either side is enough
     * because distanceMetres is rounded, and tight enough to fail on a sphere/spheroid gap of about
     * 0.3 percent.
     */
    @Test
    @DisplayName("the radius boundary includes and excludes the cinema sitting on it")
    void radiusBoundaryIsExact() {
        NearestCinema third = cinemas.nearest(LIME_STREET_LAT, LIME_STREET_LON, 3).getLast();
        int onTheLine = third.distanceMetres();

        List<NearestCinema> justInside =
                cinemas.within(LIME_STREET_LAT, LIME_STREET_LON, onTheLine + 1);
        List<NearestCinema> justOutside =
                cinemas.within(LIME_STREET_LAT, LIME_STREET_LON, onTheLine - 1);

        assertTrue(justInside.stream().anyMatch(c -> c.id() == third.id()),
                "a cinema " + onTheLine + "m away was missing from a radius of "
                        + (onTheLine + 1) + "m");
        assertTrue(justOutside.stream().noneMatch(c -> c.id() == third.id()),
                "a cinema " + onTheLine + "m away appeared in a radius of "
                        + (onTheLine - 1) + "m");
    }

    /**
     * Fair Isle: the nearest cinema is hundreds of km away. The fallback returns an empty list plus
     * the one cinema outside it, so the client can say how far the closest is.
     */
    @Test
    @DisplayName("an empty radius answers with the nearest cinema outside it")
    void emptyRadiusFallsBackToTheNearest() {
        CinemasWithin answer = controller.within(59.53, -1.63, 20_000);

        assertTrue(answer.cinemas().isEmpty(),
                "Fair Isle unexpectedly has a cinema within 20km");
        assertNotNull(answer.nearestOutside(),
                "the radius was empty and no fallback was offered, which is the blank screen");
        assertTrue(answer.nearestOutside().distanceMetres() > 20_000,
                "the fallback is inside the radius, so it should have been in the list");
    }

    /**
     * The clamp read back: a client asking for 500km must be told it got 50. The expected value
     * comes from the property, not a literal.
     */
    @Test
    @DisplayName("a radius over the cap comes back as the cap")
    void radiusIsClamped() {
        CinemasWithin answer =
                controller.within(LIME_STREET_LAT, LIME_STREET_LON, 500_000);

        assertEquals(withinMax, answer.radiusMetres(),
                "the response did not report the radius it actually used");


    }

    /**
     * The filter accounts for every row: two markets not summing to the whole means a cinema has a
     * country that is neither, which V22's foreign key should prevent.
     */
    @Test
    @DisplayName("the country filter partitions the list and loses nothing")
    void countryFilterPartitionsTheList() {
        List<CinemaSummary> all = cinemas.all();
        List<CinemaSummary> gb = cinemas.inCountry("GB");
        List<CinemaSummary> india = cinemas.inCountry("IN");

        assertEquals(all.size(), gb.size() + india.size(),
                "the two markets do not add up to the whole list");
        assertTrue(gb.stream().allMatch(c -> "GB".equals(c.country())),
                "a non-GB cinema came back from the GB filter");
        assertTrue(india.stream().allMatch(c -> "IN".equals(c.country())),
                "a non-IN cinema came back from the IN filter");
    }

    /**
     * A filter answers "none", it does not refuse. The valid set lives in the country table.
     */
    @Test
    @DisplayName("an unrecognised country is an empty list, not an error")
    void unknownCountryIsEmpty() {
        assertTrue(cinemas.inCountry("ZZ").isEmpty(),
                "a country code that is not in the country table returned rows");
    }

    /**
     * The join-to-screen trap, aimed at the rollup. A LEFT JOIN screen would count each cinema once
     * per screen and this sum would jump from 980 to about 1,800.
     */
    @Test
    @DisplayName("the city rollup accounts for every cinema exactly once")
    void cityRollupCountsEveryCinema() {
        List<CinemaCity> cities = cinemas.cities();

        long cinemaRows = jdbc.sql("SELECT count(*) FROM cinema")
                .query(Long.class).single();
        long distinctCities = jdbc.sql("""
                        SELECT count(*)
                        FROM (SELECT DISTINCT country, state, city FROM cinema) d
                        """)
                .query(Long.class).single();

        assertEquals(distinctCities, cities.size(),
                "the rollup has a different number of groups than the table has cities");
        assertEquals(cinemaRows,
                cities.stream().mapToInt(CinemaCity::cinemaCount).sum(),
                "the city counts do not sum to the table, so a join multiplied or dropped rows");
    }

    /**
     * The centroid against the rows it came from. A mean outside its own extent is impossible, so
     * this fails only if ST_Y and ST_X were crossed or the ::geometry cast changed. Filters on city
     * alone, so a second Liverpool elsewhere would break it, the same simplification as V25's city
     * assignment.
     */
    @Test
    @DisplayName("the city pin sits inside the extent of its own cinemas")
    void cityPinSitsInsideItsOwnCinemas() {
        CinemaCity liverpool = cinemas.cities().stream()
                .filter(c -> "Liverpool".equals(c.city()))
                .findFirst()
                .orElseThrow(() -> new AssertionError("no Liverpool in the city rollup"));

        List<CinemaSummary> its = cinemas.all().stream()
                .filter(c -> "Liverpool".equals(c.city()))
                .toList();

        double minLat = its.stream().mapToDouble(CinemaSummary::latitude).min().orElseThrow();
        double maxLat = its.stream().mapToDouble(CinemaSummary::latitude).max().orElseThrow();
        double minLon = its.stream().mapToDouble(CinemaSummary::longitude).min().orElseThrow();
        double maxLon = its.stream().mapToDouble(CinemaSummary::longitude).max().orElseThrow();

        assertTrue(liverpool.latitude() >= minLat && liverpool.latitude() <= maxLat,
                "the city latitude is outside its own cinemas, got " + liverpool.latitude());
        assertTrue(liverpool.longitude() >= minLon && liverpool.longitude() <= maxLon,
                "the city longitude is outside its own cinemas, got " + liverpool.longitude());
        assertEquals(its.size(), liverpool.cinemaCount(),
                "the rollup and the full list disagree on how many cinemas Liverpool has");
    }

    /**
     * Absence of a price is not zero. Tests run with the seeder off and V13 seeded only Jaipur, so
     * every GB cinema has none. The non-empty assertion first, so it cannot pass by finding no
     * cinemas.
     */
    @Test
    @DisplayName("a cinema with no screenings in the window reports no from-price")
    void noScreeningsMeansNoFromPrice() {
        CinemasWithin answer =
                controller.within(LIME_STREET_LAT, LIME_STREET_LON, 20_000);

        assertFalse(answer.cinemas().isEmpty(),
                "no cinemas within 20km of Lime Street, so there is nothing to check");

        for (NearestCinema cinema : answer.cinemas()) {
            assertNull(cinema.fromPriceMinor(),
                    cinema.name() + " reported a from-price with no screenings seeded");
        }
    }

    /**
     * Guards against min() over base_from_price_minor in SQL: one line, and the wrong number, since
     * it is before all five rules. No assertion compares to a minimum computed here, deliberately:
     * both read the Clock, and a test comparing two clock-derived prices fails once a year (see
     * ShowtimeListingTest.oneAgreesWithTheListing). It checks what cannot drift instead.
     */
    @Test
    @DisplayName("the from-price is the priced minimum, not the base minimum")
    void fromPriceIsNotTheBaseMinimum() {
        long cinemaId = cinemaId("Cinepolis", "Jaipur");
        CinemaDetail cinepolis = cinemas.detail(cinemaId);

        CinemasWithin answer = controller.within(
                cinepolis.latitude(), cinepolis.longitude(), 20_000);

        Integer reported = answer.cinemas().stream()
                .filter(c -> c.id() == cinemaId)
                .findFirst()
                .orElseThrow(() -> new AssertionError("Cinepolis was not in its own radius"))
                .fromPriceMinor();

        assertNotNull(reported, "Cinepolis has seeded screenings and reported no from-price");

        Instant now = clock.instant();
        Instant until = now.plus(Duration.ofHours(fromPriceWindowHours));

        List<ShowtimeRow> inWindow = showtimes.upcomingRows(cinemaId, 500).stream()
                .filter(row -> !row.startsAt().isAfter(until))
                .toList();

        assertFalse(inWindow.isEmpty(),
                "no screenings at Cinepolis in the next " + fromPriceWindowHours + " hours");

        int minBase = inWindow.stream()
                .mapToInt(ShowtimeRow::baseFromPriceMinor)
                .min().orElseThrow();
        int minPriced = inWindow.stream()
                .mapToInt(row -> pricing.priceFor(
                        row.baseFromPriceMinor(), row.facts(), now).adjustedPriceMinor())
                .min().orElseThrow();

        if (minBase != minPriced) {
            assertNotEquals(minBase, reported.intValue(),
                    "the from-price is the base minimum, so the rules were never applied");
        }
    }

    /**
     * The fold turns one row per screening into one per cinema, dropping no cinema and keeping no
     * screening. Collectors.toMap without a merge function throws on the second screening at a
     * cinema, so a missing Math::min fails this loudly.
     */
    @Test
    @DisplayName("pricing changes the prices and not the shape of the list")
    void pricingDoesNotChangeTheShapeOfTheList() {
        CinemaDetail cinepolis = cinemas.detail(cinemaId("Cinepolis", "Jaipur"));
        double lat = cinepolis.latitude();
        double lon = cinepolis.longitude();

        List<NearestCinema> geography = cinemas.within(lat, lon, 20_000);
        CinemasWithin priced = controller.within(lat, lon, 20_000);

        assertEquals(geography.size(), priced.cinemas().size(),
                "the priced list and the geography disagree on how many cinemas are in the radius");
        assertEquals(geography.stream().map(NearestCinema::id).toList(),
                priced.cinemas().stream().map(NearestCinema::id).toList(),
                "pricing reordered the radius");
        assertTrue(priced.cinemas().stream().anyMatch(c -> c.fromPriceMinor() != null),
                "no cinema near Jaipur got a price, so the price query matched nothing");
    }
}
package com.mohit.screenbook;

import com.mohit.screenbook.catalogue.CinemaQuery;
import com.mohit.screenbook.catalogue.CinemaSummary;
import com.mohit.screenbook.catalogue.FilmQuery;
import com.mohit.screenbook.catalogue.FilmSuggestion;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Film search and the filmId filter on the cinema list.
 *
 * Asserted by property, not by title lists. The films come from the migrations
 * and the ingestion, so a test that named which films a country has would
 * break the day a migration adds one. Each test says what must be true of
 * whatever comes back.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@ActiveProfiles("test")
class FilmSearchTest {

    @Autowired
    FilmQuery films;

    @Autowired
    CinemaQuery cinemas;

    @Autowired
    JdbcClient jdbc;

    @Test
    @DisplayName("a suggestion is a title containing the text, whatever its case")
    void matchesAnywhereInTheTitleIgnoringCase() {
        List<FilmSuggestion> hits = films.suggest("ZILLA", null, 8);

        assertFalse(hits.isEmpty(), "V21 seeds Godzilla Minus Zero, so 'zilla' must find it");
        assertTrue(hits.stream().allMatch(f -> f.title().toLowerCase().contains("zilla")),
                "a title without the text was suggested");
    }

    /**
     * The escaping, as an assertion. Unescaped, "%%" is two wildcards and
     * matches every title in the table.
     */
    @Test
    @DisplayName("LIKE wildcards typed by the viewer are literal characters")
    void wildcardsAreEscaped() {
        assertEquals(List.of(), films.suggest("%%", null, 8));
        assertEquals(List.of(), films.suggest("__", null, 8));
    }

    @Test
    @DisplayName("a country scopes suggestions to films released there")
    void isScopedByRegion() {
        List<FilmSuggestion> hits = films.suggest("a", "GB", 50);

        assertFalse(hits.isEmpty(), "a single letter should match some British title");
        for (FilmSuggestion hit : hits) {
            Boolean releasedInGb = jdbc.sql("""
                            SELECT exists(SELECT 1 FROM film_region
                                           WHERE film_id = :id AND region = 'GB')
                            """)
                    .param("id", hit.id())
                    .query(Boolean.class)
                    .single();
            assertTrue(releasedInGb, hit.title() + " has no GB region row");
        }
    }

    @Test
    @DisplayName("a film in two regions is suggested once, not once per region")
    void isNotDuplicatedAcrossRegions() {
        List<FilmSuggestion> hits = films.suggest("a", null, 500);

        assertEquals(hits.size(), hits.stream().map(FilmSuggestion::id).distinct().count(),
                "a film appeared twice, so the region check has become a join");
    }

    @Test
    @DisplayName("the film filter lists only cinemas with a screening still to come")
    void showingMeansAFutureScreening() {
        long filmId = jdbc.sql("""
                        SELECT st.film_id
                        FROM showtime st
                        WHERE st.starts_at > now()
                        LIMIT 1
                        """)
                .query(Long.class)
                .single();

        List<CinemaSummary> showing = cinemas.showing(filmId, null);

        assertFalse(showing.isEmpty(), "a film with a future screening has at least one cinema");
        for (CinemaSummary cinema : showing) {
            Boolean hasOne = jdbc.sql("""
                            SELECT exists(SELECT 1
                                            FROM showtime st
                                            JOIN screen s ON s.id = st.screen_id
                                           WHERE s.cinema_id = :cinemaId
                                             AND st.film_id  = :filmId
                                             AND st.starts_at > now())
                            """)
                    .param("cinemaId", cinema.id())
                    .param("filmId", filmId)
                    .query(Boolean.class)
                    .single();
            assertTrue(hasOne, cinema.name() + " was listed without a screening of the film");
        }
        assertEquals(showing.size(), showing.stream().map(CinemaSummary::id).distinct().count(),
                "a cinema was listed once per screening");
    }

    @Test
    @DisplayName("the film filter respects the country, and an unknown film is empty")
    void combinesWithCountry() {
        long filmId = jdbc.sql("SELECT film_id FROM showtime WHERE starts_at > now() LIMIT 1")
                .query(Long.class)
                .single();

        assertTrue(cinemas.showing(filmId, "GB").stream().allMatch(c -> "GB".equals(c.country())));
        assertEquals(List.of(), cinemas.showing(-1L, null));
    }
}

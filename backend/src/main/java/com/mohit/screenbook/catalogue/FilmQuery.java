package com.mohit.screenbook.catalogue;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Film search for the combobox. Plain SQL, like the other read queries.
 */
@Repository
public class FilmQuery {

    /* Titles that match, prefix matches first.

       ILIKE is Postgres's case-insensitive LIKE. It cannot use a plain btree
       index when the pattern starts with a wildcard, so this is a sequential
       scan of the film table. That is the right call at 70-odd films and the
       wrong one at 70,000, where a pg_trgm GIN index is the answer. The table
       has the first size and the comment is here so the trade is a choice.

       The pattern is built in Java with LIKE's own wildcards escaped. A viewer
       who types "100%" or "a_b" is asking for those characters, not for a
       wildcard, and an unescaped % would match every title. ESCAPE '!' rather
       than the default backslash, because a backslash inside a Java text block
       and again inside a SQL literal is two layers of escaping to get wrong.

       Scoped by film_region with EXISTS rather than a join. A film can be
       released in both countries, and a join to film_region would return it
       twice, once per region, where EXISTS asks the yes or no question that is
       actually meant: is this film shown in this country. The country is
       optional, because the planet view has no country chosen, and
       CAST(:country AS text) IS NULL is how one statement serves both. The
       cast is needed because Postgres cannot infer the type of a bare NULL
       parameter.

       ORDER BY puts titles that start with the text first. "god" should offer
       Godzilla before a film that merely has "god" in the middle, the same
       rule CinemaSearch uses for cities. */
    private static final String SUGGEST = """
            SELECT f.id              AS id,
                   f.title           AS title,
                   f.poster_path     AS poster_path,
                   f.overview        AS overview,
                   f.runtime_minutes AS runtime_minutes
            FROM film f
            WHERE f.title ILIKE :anywhere ESCAPE '!'
              AND (CAST(:country AS text) IS NULL
                   OR EXISTS (SELECT 1
                                FROM film_region fr
                               WHERE fr.film_id = f.id
                                 AND fr.region  = :country))
            ORDER BY (f.title ILIKE :prefix ESCAPE '!') DESC, f.title
            LIMIT :limit
            """;

    private final JdbcClient jdbc;

    FilmQuery(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<FilmSuggestion> suggest(String text, String country, int limit) {
        String escaped = text
                .replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");

        return jdbc.sql(SUGGEST)
                .param("anywhere", "%" + escaped + "%")
                .param("prefix", escaped + "%")
                .param("country", country)
                .param("limit", limit)
                .query((rs, rowNum) -> new FilmSuggestion(
                        rs.getLong("id"),
                        rs.getString("title"),
                        rs.getString("poster_path"),
                        rs.getString("overview"),
                        rs.getInt("runtime_minutes")))
                .list();
    }
}

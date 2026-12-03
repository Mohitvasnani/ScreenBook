package com.mohit.screenbook.catalogue;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Film search for the combobox, in plain SQL like the other read queries.
 */
@Repository
public class FilmQuery {

    // Prefix matches first. ILIKE cannot use a btree index with a leading wildcard, so this scans
    // the film table. Fine at 70 films; at 70,000 a pg_trgm GIN index is the fix. The pattern is
    // built in Java with LIKE wildcards escaped, so "100%" matches those characters. ESCAPE '!'
    // because a backslash inside a text block and a SQL literal is two layers to get wrong. EXISTS
    // rather than a join on film_region, because a film released in both countries would come back
    // twice. country is optional (the planet view has none), hence CAST(:country AS text) IS NULL:
    // Postgres cannot infer the type of a bare NULL.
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

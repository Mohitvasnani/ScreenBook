package com.mohit.screenbook.catalogue;

/**
 * One row of GET /api/films/suggest. overview is for display only and nullable. posterPath is
 * TMDB's path, not a URL, also nullable.
 */
public record FilmSuggestion(
        long id,
        String title,
        String posterPath,
        String overview,
        int runtimeMinutes
) {
}

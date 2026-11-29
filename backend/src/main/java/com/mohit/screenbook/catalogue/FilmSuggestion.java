package com.mohit.screenbook.catalogue;

/**
 * One row of GET /api/films/suggest. Field names are the JSON keys, so this
 * file and docs/api-contract.md have to agree.
 *
 * overview is the film's description. It is here for display only: a viewer
 * choosing between two films with similar titles reads it, and nothing
 * filters or searches on it. Nullable, because film.overview has no NOT NULL.
 *
 * posterPath is TMDB's path and not a URL, for the reason ShowtimeSummary
 * gives. Also nullable.
 */
public record FilmSuggestion(
        long id,
        String title,
        String posterPath,
        String overview,
        int runtimeMinutes
) {
}

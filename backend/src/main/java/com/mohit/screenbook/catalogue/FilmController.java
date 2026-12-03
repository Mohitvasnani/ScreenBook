package com.mohit.screenbook.catalogue;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/films")
public class FilmController {

    // Two characters, the same floor CinemaSearch uses on the client.
    private static final int MIN_LENGTH = 2;

    private final FilmQuery films;
    private final int maxResults;

    FilmController(FilmQuery films,
                   @Value("${screenbook.films.suggest-max-results}") int maxResults) {
        this.films = films;
        this.maxResults = maxResults;
    }

    /**
     * Text under the minimum gives an empty list, not a 400: a box that fires per keystroke will
     * send short ones. An unknown country code is an empty list too.
     */
    @GetMapping("/suggest")
    public List<FilmSuggestion> suggest(@RequestParam String q,
                                        @RequestParam(required = false) String country) {
        String text = q.trim();
        if (text.length() < MIN_LENGTH) {
            return List.of();
        }
        return films.suggest(text, country, maxResults);
    }
}

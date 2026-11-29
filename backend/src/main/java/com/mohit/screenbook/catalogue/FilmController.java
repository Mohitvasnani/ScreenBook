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

    /* Two characters, the same floor CinemaSearch uses on the client. One
       letter matches half the table and answers nothing. */
    private static final int MIN_LENGTH = 2;

    private final FilmQuery films;
    private final int maxResults;

    FilmController(FilmQuery films,
                   @Value("${screenbook.films.suggest-max-results}") int maxResults) {
        this.films = films;
        this.maxResults = maxResults;
    }

    /**
     * Films whose title contains q, for the search box.
     *
     * Text under the minimum is an empty list rather than a 400. A box that
     * sends a request per keystroke will send a one letter one, and "nothing
     * yet" is an answer, not a mistake. country narrows to films shown there
     * and is optional; an unknown code is an empty list, for the reason
     * CinemaQuery.inCountry gives.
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

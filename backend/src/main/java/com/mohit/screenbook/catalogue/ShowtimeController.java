package com.mohit.screenbook.catalogue;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/showtimes")
public class ShowtimeController {

    private final ShowtimeListService showtimes;
    private final SeatMapService seatMap;
    private final int maxResults;
    private final int maxPerDay;

    ShowtimeController(ShowtimeListService showtimes, SeatMapService seatMap,
                       @Value("${screenbook.showtimes.max-results}") int maxResults,
                       @Value("${screenbook.showtimes.max-per-day}") int maxPerDay) {
        this.showtimes = showtimes;
        this.seatMap = seatMap;
        this.maxResults = maxResults;
        this.maxPerDay = maxPerDay;
    }

    /**
     * cinemaId is required, with no default.
     *
     * There is no sensible default. 130 cinemas have 6,366 upcoming screenings
     * between them, and the twelve soonest on earth is not a listing anyone can
     * read: at four slots a day it is tonight at four arbitrary buildings in two
     * countries. "What is on near me" is answered by picking a cinema first,
     * which is what the cinema endpoints are for.
     *
     * A missing parameter is a 400 from Spring itself, in problem+json, so this
     * needs no check of its own.
     */
    /**
     * date is optional. Without it this is the soonest few, which is what it
     * always was. With it, it is that calendar day at the cinema, in the
     * cinema's own timezone, and the cap is the day's, not the list's: a day is
     * a bounded thing a viewer reads whole, where "soonest" has to stop
     * somewhere.
     *
     * ISO.DATE is what makes "2026-12-05" parse into a LocalDate, and nothing
     * else does: without the annotation Spring has no format to try. A value
     * that does not parse is a 400 from Spring, like a non-numeric cinemaId.
     */
    @GetMapping
    public List<ShowtimeSummary> list(
            @RequestParam long cinemaId,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return date == null
                ? showtimes.upcoming(cinemaId, maxResults)
                : showtimes.onDay(cinemaId, date, maxPerDay);
    }

    /**
     * Which days at this cinema still have something on, with a count, for the
     * date strip. A literal path, so it wins over /{showtimeId} below and
     * "days" is never parsed as an id.
     */
    @GetMapping("/days")
    public List<ShowtimeDay> days(@RequestParam long cinemaId) {
        return showtimes.days(cinemaId);
    }

    /**
     * One screening, so a page reached by URL with only a showtime id does not
     * have to find it in a list it cannot ask for. The seat map and the checkout
     * are both reached that way, and both need the film, the time and the cinema
     * to render a heading.
     */
    @GetMapping("/{showtimeId}")
    public ShowtimeSummary one(@PathVariable long showtimeId) {
        return showtimes.one(showtimeId);
    }

    @GetMapping("/{showtimeId}/seats")
    public SeatMapResponse seats(@PathVariable long showtimeId) {
        return seatMap.forShowtime(showtimeId);
    }
}
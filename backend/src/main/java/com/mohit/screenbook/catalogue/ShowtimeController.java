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
     * cinemaId is required: there is no sensible default listing. A missing parameter is a 400 from
     * Spring.
     */
    /**
     * date is optional. Without it, the soonest few. With it, that calendar day in the cinema's own
     * timezone, capped per day. ISO.DATE is what makes Spring parse it.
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
     * Days at this cinema that still have something on, for the date strip. A literal path wins
     * over /{showtimeId}.
     */
    @GetMapping("/days")
    public List<ShowtimeDay> days(@RequestParam long cinemaId) {
        return showtimes.days(cinemaId);
    }

    /**
     * One screening, for pages reached by URL with only a showtime id.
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
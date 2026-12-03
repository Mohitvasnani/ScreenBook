package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.pricing.PricingRules;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Cinemas with the cheapest price on sale at each. Two queries in one read-only transaction and one
 * clock reading, so the cinemas, their prices and the lead-time rule all agree.
 */
@Service
public class CinemaListService {

    private final CinemaQuery cinemas;
    private final ShowtimeQuery showtimes;
    private final PricingRules pricing;
    private final Clock clock;
    private final Duration window;

    CinemaListService(CinemaQuery cinemas,
                      ShowtimeQuery showtimes,
                      PricingRules pricing,
                      Clock clock,
                      @Value("${screenbook.cinemas.from-price-window-hours}") int windowHours) {
        this.cinemas = cinemas;
        this.showtimes = showtimes;
        this.pricing = pricing;
        this.clock = clock;
        this.window = Duration.ofHours(windowHours);
    }

    @Transactional(readOnly = true)
    public List<NearestCinema> nearest(double lat, double lon, int limit) {
        return priced(cinemas.nearest(lat, lon, limit));
    }

    /**
     * The radius, plus the nearest cinema outside it when the radius is empty. That fallback runs
     * only in the empty case and is priced too.
     */
    @Transactional(readOnly = true)
    public CinemasWithin within(double lat, double lon, int radiusMetres) {
        List<NearestCinema> inside = cinemas.within(lat, lon, radiusMetres);

        if (!inside.isEmpty()) {
            return new CinemasWithin(radiusMetres, priced(inside), null);
        }

        List<NearestCinema> fallback = priced(cinemas.nearest(lat, lon, 1));
        return new CinemasWithin(radiusMetres, List.of(),
                fallback.isEmpty() ? null : fallback.getFirst());
    }

    // No screening in the window leaves the price null. No price and a price of zero are different
    // answers.
    private List<NearestCinema> priced(List<NearestCinema> rows) {
        if (rows.isEmpty()) {
            return rows;
        }

        Instant now = clock.instant();
        Map<Long, Integer> cheapest =
                cheapestByCinema(rows.stream().map(NearestCinema::id).toList(), now);

        return rows.stream()
                .map(cinema -> cinema.withFromPrice(cheapest.get(cinema.id())))
                .toList();
    }

    /**
     * The merge function is the aggregate: a row per screening in, a row per cinema out. It lives
     * in Java because SQL min() would see base prices, before the five pricing rules apply.
     */
    private Map<Long, Integer> cheapestByCinema(List<Long> cinemaIds, Instant now) {
        return showtimes.cheapestInWindow(cinemaIds, now, now.plus(window)).stream()
                .collect(Collectors.toMap(
                        FromPriceRow::cinemaId,
                        row -> pricing.priceFor(row.baseFromPriceMinor(), row.facts(), now)
                                .adjustedPriceMinor(),
                        Math::min));
    }
}
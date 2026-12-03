package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.common.ValidationFailedException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Plain reads go straight to CinemaQuery. The two geo endpoints go through CinemaListService
 * because they need pricing. Validation and the clamp stay here, since they are part of the HTTP
 * contract.
 */
@RestController
@RequestMapping("/api/cinemas")
public class CinemaController {

    private final CinemaQuery cinemas;
    private final CinemaListService nearby;
    private final int nearestDefault;
    private final int nearestMax;
    private final int withinDefault;
    private final int withinMax;

    CinemaController(CinemaQuery cinemas,
                     CinemaListService nearby,
                     @Value("${screenbook.cinemas.nearest-default-results}") int nearestDefault,
                     @Value("${screenbook.cinemas.nearest-max-results}") int nearestMax,
                     @Value("${screenbook.cinemas.within-default-metres}") int withinDefault,
                     @Value("${screenbook.cinemas.within-max-metres}") int withinMax) {
        this.cinemas = cinemas;
        this.nearby = nearby;
        this.nearestDefault = nearestDefault;
        this.nearestMax = nearestMax;
        this.withinDefault = withinDefault;
        this.withinMax = withinMax;
    }

    /**
     * country and filmId are optional filters and combine. An unknown country is an empty list, not
     * a 400.
     */
    @GetMapping
    public List<CinemaSummary> list(@RequestParam(required = false) String country,
                                    @RequestParam(required = false) Long filmId) {
        if (filmId != null) {
            return cinemas.showing(filmId, country);
        }
        return country == null ? cinemas.all() : cinemas.inCountry(country);
    }

    @GetMapping("/cities")
    public List<CinemaCity> cities() {
        return cinemas.cities();
    }

    /**
     * limit is an Integer so absent and chosen stay distinguishable. The default lives in
     * application.properties next to the cap.
     */
    @GetMapping("/nearest")
    public List<NearestCinema> nearest(@RequestParam double lat,
                                       @RequestParam double lon,
                                       @RequestParam(required = false) Integer limit) {
        requireValidPoint(lat, lon);

        int requested = limit == null ? nearestDefault : limit;
        if (requested < 1) {
            throw new ValidationFailedException(
                    "limit must be at least 1, got %d.".formatted(requested));
        }

        // Clamped, not rejected: a client that asks for 500 should get as many as we serve.
        return nearby.nearest(lat, lon, Math.min(requested, nearestMax));
    }

    @GetMapping("/within")
    public CinemasWithin within(@RequestParam double lat,
                                @RequestParam double lon,
                                @RequestParam(required = false) Integer metres) {
        requireValidPoint(lat, lon);

        int requested = metres == null ? withinDefault : metres;
        if (requested < 1) {
            throw new ValidationFailedException(
                    "metres must be at least 1, got %d.".formatted(requested));
        }

        return nearby.within(lat, lon, Math.min(requested, withinMax));
    }

    @GetMapping("/{cinemaId}")
    public CinemaDetail detail(@PathVariable long cinemaId) {
        return cinemas.detail(cinemaId);
    }

    /**
     * NaN compares false against every bound, so isFinite is checked first.
     */
    private static void requireValidPoint(double lat, double lon) {
        if (!Double.isFinite(lat) || lat < -90 || lat > 90) {
            throw new ValidationFailedException(
                    "lat must be between -90 and 90, got %s.".formatted(lat));
        }
        if (!Double.isFinite(lon) || lon < -180 || lon > 180) {
            throw new ValidationFailedException(
                    "lon must be between -180 and 180, got %s.".formatted(lon));
        }
    }
}
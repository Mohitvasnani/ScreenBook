package com.mohit.screenbook.catalogue;

/**
 * One row of GET /api/cinemas/nearest and of the lists in /within. Fields are repeated from
 * CinemaSummary rather than wrapped, so the contract reads on its own. distanceMetres is rounded
 * once here. fromPriceMinor is the cheapest price on sale in the from-price window, after the
 * rules, and null if no screening falls in it. CinemaQuery builds these with null and
 * CinemaListService fills it in through withFromPrice.
 */
public record NearestCinema(
        long id,
        String name,
        String city,
        String state,
        String country,
        double latitude,
        double longitude,
        String currency,
        int screenCount,
        int distanceMetres,
        Integer fromPriceMinor
) {

    /**
     * A copy rather than a mutable field, so a row is never half priced.
     */
    public NearestCinema withFromPrice(Integer fromPriceMinor) {
        return new NearestCinema(id, name, city, state, country,
                latitude, longitude, currency, screenCount, distanceMetres,
                fromPriceMinor);
    }
}
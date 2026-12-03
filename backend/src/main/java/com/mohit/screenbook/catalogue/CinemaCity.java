package com.mohit.screenbook.catalogue;

/**
 * One row of GET /api/cinemas/cities: a city's cinema count and the mean position of its cinemas.
 */
public record CinemaCity(
        String country,
        String state,
        String city,
        int cinemaCount,
        double latitude,
        double longitude
) {
}
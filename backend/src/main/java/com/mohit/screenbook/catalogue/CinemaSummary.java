package com.mohit.screenbook.catalogue;

/**
 * One row of GET /api/cinemas. Latitude and longitude are plain doubles, the shape MapLibre takes.
 * No address: the detail endpoint has it.
 */
public record CinemaSummary(
        long id,
        String name,
        String city,
        String state,
        String country,
        double latitude,
        double longitude,
        String currency,
        int screenCount
) {
}
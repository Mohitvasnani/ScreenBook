package com.mohit.screenbook.catalogue;

/**
 * GET /api/cinemas/{cinemaId}. timezone is sent because startsAt is an instant and the client
 * formats it in the cinema's local time.
 */
public record CinemaDetail(
        long id,
        String name,
        String city,
        String state,
        String country,
        String address,
        double latitude,
        double longitude,
        String currency,
        String timezone,
        int screenCount
) {
}
package com.mohit.screenbook.routing;

/**
 * GET /api/cinemas/{cinemaId}/route. coordinates are GeoJSON order, longitude first, so MapLibre
 * takes them unchanged.
 */
public record RouteResponse(int distanceMetres, int durationSeconds, double[][] coordinates) {
}
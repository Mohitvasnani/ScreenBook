
package com.mohit.screenbook.catalogue;

import java.util.List;

/**
 * GET /api/cinemas/within. nearestOutside is set only when the radius is empty. radiusMetres is the
 * radius actually used, after the cap.
 */
public record CinemasWithin(int radiusMetres,
                            List<NearestCinema> cinemas,
                            NearestCinema nearestOutside) {
}
package com.mohit.screenbook.catalogue;

import java.time.LocalDate;

/**
 * One row of GET /api/showtimes/days. date is the day on the cinema's own calendar, not the
 * viewer's or UTC's. Days with nothing left are not listed.
 */
public record ShowtimeDay(LocalDate date, int showtimes) {
}

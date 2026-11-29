package com.mohit.screenbook.catalogue;

import java.time.LocalDate;

/**
 * One row of GET /api/showtimes/days: a calendar day at a cinema and how many
 * screenings it still has. Field names are the JSON keys, so this file and
 * docs/api-contract.md have to agree.
 *
 * date is the day on the cinema's wall calendar, not the viewer's and not
 * UTC's. A 00:30 screening in Jaipur is on the Jaipur date even though it is
 * still the previous day in Liverpool, and the date strip has to say what is
 * printed on the cinema's own board. It serialises as "2026-12-05", which is
 * what the date parameter on GET /api/showtimes accepts back.
 *
 * Days with nothing left are not listed. The client decides how to draw a day
 * it knows about but the server did not send.
 */
public record ShowtimeDay(LocalDate date, int showtimes) {
}

package com.mohit.screenbook.common;

import org.springframework.http.HttpStatus;

/**
 * 409 rather than 422: the request was valid when the page loaded. Like SeatsUnavailableException,
 * the client should refresh, not correct.
 */
public class ShowtimeStartedException extends ApiException {

    public ShowtimeStartedException() {
        super(HttpStatus.CONFLICT, Problems.SHOWTIME_STARTED, "Showtime started",
                "That screening has already started and can no longer be booked.");
    }
}
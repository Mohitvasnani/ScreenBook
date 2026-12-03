package com.mohit.screenbook.common;

import org.springframework.http.HttpStatus;

/**
 * 422, not 401: nobody is authenticating, this is a dead link. One exception for expired, used and
 * never existed.
 */
public class InvalidResetTokenException extends ApiException {

    public InvalidResetTokenException() {
        super(HttpStatus.UNPROCESSABLE_CONTENT, Problems.INVALID_RESET_TOKEN,
                "Invalid reset link",
                "That reset link is invalid or has expired. Request a new one.");
    }
}
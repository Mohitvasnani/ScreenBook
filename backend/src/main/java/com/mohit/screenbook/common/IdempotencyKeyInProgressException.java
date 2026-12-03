package com.mohit.screenbook.common;

import org.springframework.http.HttpStatus;

/**
 * A retry that arrived while the first attempt is still running. There is no honest answer yet, so
 * the client is told to ask again.
 */
public class IdempotencyKeyInProgressException extends ApiException {

    public IdempotencyKeyInProgressException() {
        super(HttpStatus.CONFLICT, Problems.IDEMPOTENCY_KEY_IN_PROGRESS,
                "Request in progress",
                "A request with that Idempotency-Key is still being processed. Retry in a moment.");
    }
}
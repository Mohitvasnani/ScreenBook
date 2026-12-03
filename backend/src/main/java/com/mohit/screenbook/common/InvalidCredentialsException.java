package com.mohit.screenbook.common;

import org.springframework.http.HttpStatus;

/**
 * One exception for unknown account and wrong password, so status codes do not reveal which
 * addresses exist.
 */
public class InvalidCredentialsException extends ApiException {

    public InvalidCredentialsException() {
        super(HttpStatus.UNAUTHORIZED, Problems.INVALID_CREDENTIALS,
                "Invalid credentials", "That email and password do not match an account.");
    }
}
package com.mohit.screenbook.auth;

import jakarta.validation.constraints.NotBlank;

/**
 * No @Size or @Email on purpose: validating a credential's shape tells an attacker which guesses
 * are worth trying, and an old password must still log in.
 */
public record LoginRequest(
        @NotBlank(message = "is required") String email,
        @NotBlank(message = "is required") String password
) {
}
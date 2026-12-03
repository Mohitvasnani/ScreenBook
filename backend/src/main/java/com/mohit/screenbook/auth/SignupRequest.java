package com.mohit.screenbook.auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * No composition rules: NIST guidance is that they push people toward Password1! and away from
 * length. 72 bytes is BCrypt's ceiling; it ignores the rest, so rejecting is honest and truncating
 * is not.
 */
public record SignupRequest(
        @NotBlank(message = "is required")
        @Email(message = "must be a valid email address")
        @Size(max = 254, message = "is too long")
        String email,

        @NotBlank(message = "is required")
        @Size(min = 8, max = 72, message = "must be between 8 and 72 characters")
        String password,

        @NotBlank(message = "is required")
        @Size(max = 80, message = "is too long")
        String displayName
) {
}
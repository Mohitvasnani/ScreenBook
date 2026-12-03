package com.mohit.screenbook.auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;

public record ForgotPasswordRequest(
        @NotBlank(message = "is required")
        @Email(message = "must be a valid email address")
        String email
) {
}
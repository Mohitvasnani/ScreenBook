package com.mohit.screenbook.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * The token names the account, so there is no address here; trusting a supplied one would let any
 * valid token reset anybody. Bounds match signup. 72 is BCrypt's limit: it ignores everything past
 * that.
 */
public record ResetPasswordRequest(
        @NotBlank(message = "is required") String token,

        @NotBlank(message = "is required")
        @Size(min = 8, max = 72, message = "must be between 8 and 72 characters")
        String password
) {
}
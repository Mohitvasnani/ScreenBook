package com.mohit.screenbook.common;

import java.util.Locale;

/**
 * One definition of a canonical email. The rule used to live in two places (Booking trimmed and
 * lowercased, the idempotency hash only lowercased) and the gap would show up as a legitimate retry
 * reported as key reuse. Both app_user.email and booking.email have CHECK (email = lower(email)),
 * so skipping this fails in Postgres.
 */
public final class Emails {

    private Emails() {
    }

    /**
     * Null for anything with no address, so absent has one form. Locale.ROOT, because the default
     * locale turns I into a dotless i under Turkish settings.
     */
    public static String normalise(String email) {
        if (email == null || email.isBlank()) {
            return null;
        }
        return email.trim().toLowerCase(Locale.ROOT);
    }
}

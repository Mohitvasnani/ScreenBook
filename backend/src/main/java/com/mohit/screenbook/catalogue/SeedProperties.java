package com.mohit.screenbook.catalogue;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.LocalTime;
import java.util.List;

/**
 * The seeding schedule, in config because these are numbers someone tunes for a demo. slots binds
 * as LocalTime so a typo fails at startup with the property named. The checks run whenever the
 * record is built, enabled or not: zero days or no slots would otherwise seed nothing without any
 * error.
 */
@ConfigurationProperties(prefix = "screenbook.seed")
public record SeedProperties(
        boolean enabled,
        int days,
        List<LocalTime> slots,
        int keepPastDays
) {
    public SeedProperties {
        if (days < 1) {
            throw new IllegalArgumentException(
                    "screenbook.seed.days must be at least 1, was " + days);
        }
        if (slots == null || slots.isEmpty()) {
            throw new IllegalArgumentException(
                    "screenbook.seed.slots must list at least one time of day");
        }
        if (keepPastDays < 0) {
            throw new IllegalArgumentException(
                    "screenbook.seed.keep-past-days cannot be negative, was " + keepPastDays);
        }
    }
}
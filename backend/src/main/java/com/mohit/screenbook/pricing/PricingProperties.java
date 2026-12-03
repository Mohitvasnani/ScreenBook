package com.mohit.screenbook.pricing;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.Set;

/**
 * The band configuration, externalised so the demo can be tuned without a rebuild and tests can
 * build their own values. A test reading production config would break whenever the demo is tuned.
 */
@ConfigurationProperties(prefix = "screenbook.pricing")
public record PricingProperties(
        Occupancy occupancy,
        LeadTime leadTime,
        TimeOfDay timeOfDay,
        Weekend dayOfWeek,
        WeeksSinceRelease weeksSinceRelease,

        // No zone here: it is a fact about the cinema and arrives at priceFor as a parameter. A
        // default would let a new call site reintroduce the bug silently.

        /**
         * Ceiling on the total adjustment. A backstop: the five rules sum to exactly this, so it
         * cannot fire with the shipped config. It stops a mistyped band producing a four-figure
         * ticket, and some Indian states cap ticket prices.
         */
        int maxAdjustmentBp
) {
    /**
     * Thresholds are whole percents of the house.
     */
    public record Occupancy(int halfFullBp, int nearlyFullBp,
                            int halfFullThreshold, int nearlyFullThreshold) {
    }

    /**
     * Hours until the screening starts.
     */
    public record LeadTime(int soonBp, int imminentBp,
                           int soonHours, int imminentHours) {
    }

    /**
     * Local clock times, inclusive at both ends.
     */
    public record TimeOfDay(int eveningBp, LocalTime eveningFrom, LocalTime eveningTo) {
    }

    public record Weekend(int weekendBp, Set<DayOfWeek> weekendDays) {
    }

    /**
     * Age of the film on the day shown, in whole weeks. Four outcomes: a screening before release
     * is a premiere, not extreme opening week. openingWeeks and recentWeeks are exclusive upper
     * bounds, like LeadTime, so labels come from the thresholds.
     */
    public record WeeksSinceRelease(int previewBp, int openingBp, int recentBp,
                                    int openingWeeks, int recentWeeks) {
    }
}
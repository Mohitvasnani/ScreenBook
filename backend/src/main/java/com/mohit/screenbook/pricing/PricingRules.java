package com.mohit.screenbook.pricing;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;

/**
 * What a seat costs and why, as a pure function: no Clock, repository or transaction, so it tests
 * with plain JUnit and no Docker. The rules are additive, not multiplied, so each line is
 * independently true.
 */
@Component
public class PricingRules {

    // Stored on hold_price_rule, so renaming one is a migration.
    static final String OCCUPANCY = "OCCUPANCY";
    static final String LEAD_TIME = "LEAD_TIME";
    static final String TIME_OF_DAY = "TIME_OF_DAY";
    static final String DAY_OF_WEEK = "DAY_OF_WEEK";
    static final String WEEKS_SINCE_RELEASE = "WEEKS_SINCE_RELEASE";
    static final String CAP = "CAP";

    private final PricingProperties config;

    PricingRules(PricingProperties config) {
        this.config = config;
    }

    /**
     * The listed price, the adjusted price, and one line per rule, zero bands included. Everything
     * about the screening arrives as one record, so a caller cannot swap two Instants and still
     * compile.
     */
    public PriceBreakdown priceFor(int basePriceMinor,
                                   ScreeningFacts screening,
                                   Instant now) {

        // Worked out once: three rules need a local clock or date, and an instant has neither
        // without a zone.
        ZonedDateTime local = screening.startsAt().atZone(screening.zone());

        List<PriceRule> lines = new ArrayList<>(List.of(
                occupancyLine(basePriceMinor,
                        screening.seatsTaken(), screening.seatsTotal()),
                leadTimeLine(basePriceMinor, screening.startsAt(), now),
                timeOfDayLine(basePriceMinor, local),
                dayOfWeekLine(basePriceMinor, local),
                weeksSinceReleaseLine(basePriceMinor,
                        screening.releasedOn(), local.toLocalDate())));

        int totalBp = lines.stream().mapToInt(PriceRule::basisPoints).sum();
        int totalAdjustment = lines.stream().mapToInt(PriceRule::adjustmentMinor).sum();

        int ceiling = config.maxAdjustmentBp();
        if (totalBp > ceiling) {
            // The cap is a line on the receipt. Its amount is the difference between the capped
            // total and what the rules asked for, not applyBp of its own basis points, so the lines
            // sum exactly to the price charged.
            int cappedAdjustment = applyBp(basePriceMinor, ceiling);
            lines.add(new PriceRule(CAP, "Capped",
                    ceiling - totalBp,
                    cappedAdjustment - totalAdjustment,
                    6));
            totalAdjustment = cappedAdjustment;
        }

        return new PriceBreakdown(
                basePriceMinor,
                basePriceMinor + totalAdjustment,
                List.copyOf(lines));
    }

    /**
     * Whole percent by integer division, so 79.6 stays in the lower band, which favours the
     * customer. The zero guard cannot fire: the seat view yields no rows for an empty screen.
     */
    private PriceRule occupancyLine(int base, int seatsTaken, int seatsTotal) {
        PricingProperties.Occupancy band = config.occupancy();
        int percent = seatsTotal <= 0 ? 0 : seatsTaken * 100 / seatsTotal;

        if (percent >= band.nearlyFullThreshold()) {
            return line(OCCUPANCY, "Nearly full", band.nearlyFullBp(), base, 1);
        }
        if (percent >= band.halfFullThreshold()) {
            return line(OCCUPANCY, "Filling up", band.halfFullBp(), base, 1);
        }
        return line(OCCUPANCY, "Quiet", 0, base, 1);
    }

    /**
     * toHours truncates, so 47h59m is in a 48 hour band and exactly 48 is not. Labels are built
     * from the thresholds. A started screening gives negative hours and lands in imminent;
     * HoldService.claim rejects those before pricing.
     */
    private PriceRule leadTimeLine(int base, Instant startsAt, Instant now) {
        PricingProperties.LeadTime band = config.leadTime();
        long hours = Duration.between(now, startsAt).toHours();

        if (hours < band.imminentHours()) {
            return line(LEAD_TIME,
                    "Under %d hours to showtime".formatted(band.imminentHours()),
                    band.imminentBp(), base, 2);
        }
        if (hours < band.soonHours()) {
            return line(LEAD_TIME,
                    "Under %d hours to showtime".formatted(band.soonHours()),
                    band.soonBp(), base, 2);
        }
        return line(LEAD_TIME, "Plenty of time", 0, base, 2);
    }

    /**
     * Inclusive at both ends.
     */
    private PriceRule timeOfDayLine(int base, ZonedDateTime local) {
        PricingProperties.TimeOfDay band = config.timeOfDay();
        LocalTime at = local.toLocalTime();

        boolean evening = !at.isBefore(band.eveningFrom())
                && !at.isAfter(band.eveningTo());

        return evening
                ? line(TIME_OF_DAY, "Evening show", band.eveningBp(), base, 3)
                : line(TIME_OF_DAY, "Daytime show", 0, base, 3);
    }

    private PriceRule dayOfWeekLine(int base, ZonedDateTime local) {
        PricingProperties.Weekend band = config.dayOfWeek();

        return band.weekendDays().contains(local.getDayOfWeek())
                ? line(DAY_OF_WEEK, "Weekend", band.weekendBp(), base, 4)
                : line(DAY_OF_WEEK, "Weekday", 0, base, 4);
    }

    /**
     * Counted from the screening's own local date, not today, so booking later cannot change the
     * band. A screening before release is a premiere, not a clamped negative.
     */
    private PriceRule weeksSinceReleaseLine(int base, LocalDate releasedOn,
                                            LocalDate screeningDate) {
        PricingProperties.WeeksSinceRelease band = config.weeksSinceRelease();

        // First, because WEEKS.between throws on null. An unknown date makes no claim.
        if (releasedOn == null) {
            return line(WEEKS_SINCE_RELEASE, "Release date unknown", 0, base, 5);
        }

        // Tested on dates, not the week count: WEEKS.between truncates toward zero, so a film out
        // tomorrow is 0 weeks and "weeks < 0" would never fire.
        if (screeningDate.isBefore(releasedOn)) {
            return line(WEEKS_SINCE_RELEASE, "Preview", band.previewBp(), base, 5);
        }

        long weeks = ChronoUnit.WEEKS.between(releasedOn, screeningDate);

        if (weeks < band.openingWeeks()) {
            return line(WEEKS_SINCE_RELEASE,
                    "Under %d weeks since release".formatted(band.openingWeeks()),
                    band.openingBp(), base, 5);
        }
        if (weeks < band.recentWeeks()) {
            return line(WEEKS_SINCE_RELEASE,
                    "Under %d weeks since release".formatted(band.recentWeeks()),
                    band.recentBp(), base, 5);
        }
        return line(WEEKS_SINCE_RELEASE, "Long run", 0, base, 5);
    }

    // One place where a line's money is worked out, so every band rounds alike.
    private static PriceRule line(String code, String label,
                                  int basisPoints, int base, int sortOrder) {
        return new PriceRule(code, label, basisPoints,
                applyBp(base, basisPoints), sortOrder);
    }

    /**
     * Scales by basis points (10000 is 100%), rounding half away from zero. The product is a long:
     * a seat above about 5,370 rupees at 4000 bp overflows an int, and a silent wraparound in a
     * price is the worst failure. Negative bp is real: discounts and the cap.
     */
    static int applyBp(int baseMinor, int basisPoints) {
        long n = (long) baseMinor * basisPoints;
        return (int) (n >= 0 ? (n + 5_000) / 10_000 : -((-n + 5_000) / 10_000));
    }
}
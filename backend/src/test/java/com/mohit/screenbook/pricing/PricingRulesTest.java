package com.mohit.screenbook.pricing;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.EnumSet;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * The pricing rules in isolation: no Spring, no Docker. priceFor is pure, so these run in
 * milliseconds and are the only fast tests here. Config is built here, not read from
 * application.properties, so tuning a band does not break them. Each case isolates one rule by
 * keeping the other four in their zero band: empty house, Wednesday, mid-afternoon, three days out,
 * unknown release date.
 */
class PricingRulesTest {

    /**
     * 200 rupees in paise.
     */
    private static final int BASE = 20_000;
    private static final int SEATS = 120;

    // The zone is the cinema's, so it is an argument. Most cases use Jaipur; Liverpool exists for
    // the two cases that were impossible with one global zone.
    private static final ZoneId KOLKATA = ZoneId.of("Asia/Kolkata");
    private static final ZoneId LIVERPOOL = ZoneId.of("Europe/London");

    /**
     * Wednesday 11 November 2026, 14:00 in Asia/Kolkata, which is 08:30 UTC.
     */
    private static final Instant WED_AFTERNOON = Instant.parse("2026-11-11T08:30:00Z");

    /**
     * The same moment as a date in Asia/Kolkata, which the fifth rule sees.
     */
    private static final LocalDate SCREENING_DATE = LocalDate.of(2026, 11, 11);

    private static PricingRules rules() {
        return rules(4000);
    }

    private static PricingRules rules(int maxAdjustmentBp) {
        return new PricingRules(new PricingProperties(
                new PricingProperties.Occupancy(1000, 2000, 50, 80),
                new PricingProperties.LeadTime(500, 1000, 48, 6),
                new PricingProperties.TimeOfDay(
                        500, LocalTime.of(17, 0), LocalTime.of(22, 59)),
                new PricingProperties.Weekend(
                        500, EnumSet.of(DayOfWeek.FRIDAY, DayOfWeek.SATURDAY)),
                new PricingProperties.WeeksSinceRelease(1500, 1000, 500, 1, 4),
                maxAdjustmentBp));
    }

    /**
     * The screening with everything in its zero band. releasedOn is null in the short overload, the
     * fifth rule's zero band.
     */
    private static ScreeningFacts facts(Instant startsAt, ZoneId zone) {
        return facts(0, SEATS, startsAt, zone, null);
    }

    private static ScreeningFacts facts(int seatsTaken, int seatsTotal,
                                        Instant startsAt, ZoneId zone,
                                        LocalDate releasedOn) {
        return new ScreeningFacts(seatsTaken, seatsTotal, startsAt, zone, releasedOn);
    }

    private static Instant daysBefore(Instant startsAt, int days) {
        return startsAt.minus(Duration.ofHours(24L * days));
    }

    private static int bpOf(PriceBreakdown breakdown, String code) {
        return breakdown.rules().stream()
                .filter(rule -> rule.code().equals(code))
                .findFirst()
                .orElseThrow(() -> new AssertionError("no rule line with code " + code))
                .basisPoints();
    }

    /**
     * The invariant asserted on every case: if lines do not sum to the price, the receipt's
     * arithmetic is wrong, whether from rounding or the cap.
     */
    private static void assertAddsUp(PriceBreakdown breakdown) {
        int sum = breakdown.rules().stream()
                .mapToInt(PriceRule::adjustmentMinor)
                .sum();
        assertEquals(breakdown.adjustedPriceMinor(),
                breakdown.basePriceMinor() + sum,
                "base plus every line must equal the adjusted price");
    }


    @Test
    @DisplayName("an empty midweek matinee three days out costs the listed price")
    void neutralCaseIsUnchanged() {
        PriceBreakdown b = rules().priceFor(
                BASE, facts(WED_AFTERNOON, KOLKATA), daysBefore(WED_AFTERNOON, 3));

        assertEquals(BASE, b.adjustedPriceMinor());
        assertEquals(0, bpOf(b, PricingRules.OCCUPANCY));
        assertEquals(0, bpOf(b, PricingRules.LEAD_TIME));
        assertEquals(0, bpOf(b, PricingRules.TIME_OF_DAY));
        assertEquals(0, bpOf(b, PricingRules.DAY_OF_WEEK));
        assertEquals(0, bpOf(b, PricingRules.WEEKS_SINCE_RELEASE));
        assertAddsUp(b);
    }

    @Test
    @DisplayName("every rule produces a line even when it does not fire")
    void zeroBandsStillProduceLines() {
        PriceBreakdown b = rules().priceFor(
                BASE, facts(WED_AFTERNOON, KOLKATA), daysBefore(WED_AFTERNOON, 3));

        // Five lines, not zero, so "did not apply" stays distinguishable from "did not exist yet".
        // The API filters the zeros.
        assertEquals(5, b.rules().size());
    }


    private int occupancyBpFor(int seatsTaken) {
        return bpOf(rules().priceFor(BASE,
                        facts(seatsTaken, SEATS, WED_AFTERNOON, KOLKATA, null),
                        daysBefore(WED_AFTERNOON, 3)),
                PricingRules.OCCUPANCY);
    }

    @Test
    @DisplayName("occupancy bands, either side of 50 and 80 percent")
    void occupancyBands() {
        assertEquals(0,    occupancyBpFor(59),  "49 percent is quiet");
        assertEquals(1000, occupancyBpFor(60),  "50 percent is filling up");
        assertEquals(1000, occupancyBpFor(95),  "79 percent is still filling up");
        assertEquals(2000, occupancyBpFor(96),  "80 percent is nearly full");
        assertEquals(2000, occupancyBpFor(120), "a full house stays in the top band");
    }

    @Test
    @DisplayName("a screen with no seats does not divide by zero")
    void emptyScreenIsNotAnError() {
        PriceBreakdown b = rules().priceFor(
                BASE, facts(0, 0, WED_AFTERNOON, KOLKATA, null),
                daysBefore(WED_AFTERNOON, 3));

        assertEquals(0, bpOf(b, PricingRules.OCCUPANCY));
        assertAddsUp(b);
    }


    private int leadTimeBpFor(Duration until) {
        return bpOf(rules().priceFor(BASE,
                        facts(WED_AFTERNOON, KOLKATA), WED_AFTERNOON.minus(until)),
                PricingRules.LEAD_TIME);
    }

    @Test
    @DisplayName("lead time bands, either side of 48 and 6 hours")
    void leadTimeBands() {
        assertEquals(0,    leadTimeBpFor(Duration.ofHours(48)),
                "exactly 48 hours is outside the band");
        assertEquals(500,  leadTimeBpFor(Duration.ofHours(47).plusMinutes(59)),
                "a minute inside 48 hours is in the band");
        assertEquals(500,  leadTimeBpFor(Duration.ofHours(6)),
                "exactly 6 hours is still the outer band");
        assertEquals(1000, leadTimeBpFor(Duration.ofHours(5).plusMinutes(59)),
                "a minute inside 6 hours is imminent");
    }


    private int timeOfDayBpFor(String startsAt) {
        Instant start = Instant.parse(startsAt);
        return bpOf(rules().priceFor(BASE, facts(start, KOLKATA), daysBefore(start, 3)),
                PricingRules.TIME_OF_DAY);
    }

    /**
     * These fail if the zone is wrong: 11:30Z is not evening in UTC and is 17:00 in Asia/Kolkata.
     */
    @Test
    @DisplayName("evening window is read in the cinema's zone, not UTC")
    void timeOfDayBands() {
        assertEquals(0,   timeOfDayBpFor("2026-11-11T11:29:00Z"), "16:59 local");
        assertEquals(500, timeOfDayBpFor("2026-11-11T11:30:00Z"), "17:00 local");
        assertEquals(500, timeOfDayBpFor("2026-11-11T17:29:00Z"), "22:59 local");
        assertEquals(0,   timeOfDayBpFor("2026-11-11T17:30:00Z"), "23:00 local");
    }


    private int dayOfWeekBpFor(String startsAt) {
        Instant start = Instant.parse(startsAt);
        return bpOf(rules().priceFor(BASE, facts(start, KOLKATA), daysBefore(start, 3)),
                PricingRules.DAY_OF_WEEK);
    }

    /**
     * The sharpest version of the trap: all three are 00:30 local, so time-of-day stays quiet, and
     * the first and last differ between UTC and Asia/Kolkata.
     */
    @Test
    @DisplayName("weekend is read in the cinema's zone, not UTC")
    void dayOfWeekBands() {
        assertEquals(500, dayOfWeekBpFor("2026-11-12T19:00:00Z"),
                "Thursday in UTC, Friday 00:30 in Kolkata");
        assertEquals(500, dayOfWeekBpFor("2026-11-13T19:00:00Z"),
                "Saturday 00:30 in Kolkata");
        assertEquals(0,   dayOfWeekBpFor("2026-11-14T19:00:00Z"),
                "Saturday in UTC, Sunday 00:30 in Kolkata");
    }


    private int releaseBpFor(LocalDate releasedOn) {
        return bpOf(rules().priceFor(BASE,
                        facts(0, SEATS, WED_AFTERNOON, KOLKATA, releasedOn),
                        daysBefore(WED_AFTERNOON, 3)),
                PricingRules.WEEKS_SINCE_RELEASE);
    }

    /**
     * Every boundary, with openingWeeks 1 and recentWeeks 4 as exclusive bounds.
     */
    @Test
    @DisplayName("release age bands, at every boundary")
    void weeksSinceReleaseBands() {
        assertEquals(1500, releaseBpFor(SCREENING_DATE.plusDays(1)),
                "out tomorrow: a preview");
        assertEquals(1000, releaseBpFor(SCREENING_DATE),
                "out today: week zero");
        assertEquals(1000, releaseBpFor(SCREENING_DATE.minusDays(6)),
                "six days old is still week zero");
        assertEquals(500,  releaseBpFor(SCREENING_DATE.minusDays(7)),
                "seven days old is one week, out of the opening band");
        assertEquals(500,  releaseBpFor(SCREENING_DATE.minusDays(27)),
                "three weeks old is still recent");
        assertEquals(0,    releaseBpFor(SCREENING_DATE.minusDays(28)),
                "four weeks old is a long run");
        assertEquals(0,    releaseBpFor(null),
                "an unknown release date makes no claim");
    }

    /**
     * Regression test for the truncation trap, asserted directly.
     */
    @Test
    @DisplayName("a premiere the day before release is a preview, not opening week")
    void aPremiereIsNotClampedIntoOpeningWeek() {
        LocalDate releasesTomorrow = SCREENING_DATE.plusDays(1);

        assertEquals(0, ChronoUnit.WEEKS.between(releasesTomorrow, SCREENING_DATE),
                "the trap: the gap truncates to zero weeks, not a negative");
        assertEquals(1500, releaseBpFor(releasesTomorrow),
                "so a weeks < 0 test would have priced this as opening week");
    }

    /**
     * Why the count runs from the screening, not today: from now, the earlier booking would be a
     * preview and the later one would not.
     */
    @Test
    @DisplayName("booking later does not change the release band")
    void theBandBelongsToTheScreeningNotTheBooking() {
        ScreeningFacts screening = facts(
                0, SEATS, WED_AFTERNOON, KOLKATA, SCREENING_DATE.minusDays(6));

        assertEquals(
                bpOf(rules().priceFor(BASE, screening, daysBefore(WED_AFTERNOON, 30)),
                        PricingRules.WEEKS_SINCE_RELEASE),
                bpOf(rules().priceFor(BASE, screening, daysBefore(WED_AFTERNOON, 3)),
                        PricingRules.WEEKS_SINCE_RELEASE),
                "the same screening prices the same whenever it is booked");
    }

    @Test
    @DisplayName("a firing release band is one line and still adds up")
    void aFiringReleaseBandAddsUp() {
        PriceBreakdown b = rules().priceFor(BASE,
                facts(0, SEATS, WED_AFTERNOON, KOLKATA, SCREENING_DATE),
                daysBefore(WED_AFTERNOON, 3));

        assertEquals(1000, bpOf(b, PricingRules.WEEKS_SINCE_RELEASE));
        assertEquals(22_000, b.adjustedPriceMinor(), "10 percent on 200 rupees");
        assertEquals(5, b.rules().size());
        assertAddsUp(b);
    }


    /**
     * The reason the zone is a parameter. 14:00Z is 19:30 in Jaipur (inside the 17:00 to 22:59
     * evening band) and 14:00 in Liverpool (outside). With one global zone, exactly one was always
     * wrong.
     */
    @Test
    @DisplayName("one instant is an evening in Jaipur and an afternoon in Liverpool")
    void theEveningBandFollowsTheCinema() {
        Instant start = Instant.parse("2026-11-11T14:00:00Z");
        Instant now = daysBefore(start, 3);

        assertEquals(500,
                bpOf(rules().priceFor(BASE, facts(start, KOLKATA), now),
                        PricingRules.TIME_OF_DAY),
                "19:30 in Jaipur is an evening show");
        assertEquals(0,
                bpOf(rules().priceFor(BASE, facts(start, LIVERPOOL), now),
                        PricingRules.TIME_OF_DAY),
                "14:00 in Liverpool is not");
    }

    /**
     * The same trap one rule down. 23:00Z Thursday is 04:30 Friday in Jaipur, and Friday is a
     * weekend day here. Both local times are outside the evening window, so only the weekend line
     * can move.
     */
    @Test
    @DisplayName("the weekend band follows the cinema across the date boundary")
    void theWeekendBandFollowsTheCinema() {
        Instant start = Instant.parse("2026-11-12T23:00:00Z");
        Instant now = daysBefore(start, 3);

        assertEquals(500,
                bpOf(rules().priceFor(BASE, facts(start, KOLKATA), now),
                        PricingRules.DAY_OF_WEEK),
                "already Friday 04:30 in Jaipur");
        assertEquals(0,
                bpOf(rules().priceFor(BASE, facts(start, LIVERPOOL), now),
                        PricingRules.DAY_OF_WEEK),
                "still Thursday 23:00 in Liverpool");
    }


    /**
     * The headline case from the agreed price table: a 200 rupee seat becomes 280 at full tilt.
     * Pinned so tuning a band cannot quietly change the README's number. Four rules fire, since the
     * release date is unknown.
     */
    @Test
    @DisplayName("full house, Friday evening, three hours out: 200 becomes 280")
    void allFourRulesTogether() {
        // Friday 13 November 2026, 19:00 Asia/Kolkata.
        Instant start = Instant.parse("2026-11-13T13:30:00Z");
        PriceBreakdown b = rules().priceFor(
                BASE, facts(SEATS, SEATS, start, KOLKATA, null),
                start.minus(Duration.ofHours(3)));

        assertEquals(2000, bpOf(b, PricingRules.OCCUPANCY));
        assertEquals(1000, bpOf(b, PricingRules.LEAD_TIME));
        assertEquals(500,  bpOf(b, PricingRules.TIME_OF_DAY));
        assertEquals(500,  bpOf(b, PricingRules.DAY_OF_WEEK));
        assertEquals(0,    bpOf(b, PricingRules.WEEKS_SINCE_RELEASE));

        assertEquals(28_000, b.adjustedPriceMinor());
        assertEquals(5, b.rules().size(), "the cap must not fire at exactly the ceiling");
        assertAddsUp(b);
    }

    @Test
    @DisplayName("the 550 rupee executive seat becomes 770 in the same conditions")
    void allFourRulesOnADearerSeat() {
        Instant start = Instant.parse("2026-11-13T13:30:00Z");
        PriceBreakdown b = rules().priceFor(
                55_000, facts(SEATS, SEATS, start, KOLKATA, null),
                start.minus(Duration.ofHours(3)));

        assertEquals(77_000, b.adjustedPriceMinor());
        assertAddsUp(b);
    }


    /**
     * This config cannot reach the cap, since the four firing bands sum to its ceiling, so this
     * lowers the ceiling to prove the clamp. The cap is a receipt line, which keeps assertAddsUp
     * true.
     */
    @Test
    @DisplayName("over the ceiling, the cap appears as its own negative line")
    void capIsALineNotATruncation() {
        Instant start = Instant.parse("2026-11-13T13:30:00Z");
        PriceBreakdown b = rules(3000).priceFor(
                BASE, facts(SEATS, SEATS, start, KOLKATA, null),
                start.minus(Duration.ofHours(3)));

        assertEquals(6, b.rules().size(), "five rules plus the cap");
        assertEquals(-1000, bpOf(b, PricingRules.CAP),
                "the rules wanted 4000, the ceiling is 3000");
        assertEquals(26_000, b.adjustedPriceMinor(), "capped at 30 percent of 200");
        assertAddsUp(b);
    }


    @Test
    @DisplayName("applyBp rounds half away from zero, in integers")
    void applyBpRounds() {
        assertEquals(4000, PricingRules.applyBp(20_000, 2000));
        assertEquals(2750, PricingRules.applyBp(55_000, 500));
        assertEquals(0,    PricingRules.applyBp(20_000, 0));
        assertEquals(-2000, PricingRules.applyBp(20_000, -1000));

        // Exactly a half rounds away from zero both ways, the only rule symmetric about zero. Half-
        // up would drift discounts and surcharges apart.
        assertEquals(1,  PricingRules.applyBp(1, 5000));
        assertEquals(-1, PricingRules.applyBp(1, -5000));
    }

    @Test
    @DisplayName("a large price times a large band does not overflow")
    void noOverflow() {
        // 10 million paise at 4000 bp overflows an int. If the product inside applyBp were an int
        // this would come back negative.
        assertEquals(4_000_000, PricingRules.applyBp(10_000_000, 4000));
    }
}
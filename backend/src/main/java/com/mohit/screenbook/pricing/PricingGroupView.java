package com.mohit.screenbook.pricing;

import java.util.List;

/**
 * Why the seats of one tier on a hold cost what they do. A hold can span tiers; each tier has the
 * same percentages on a different base. baseMinor plus every adjustmentMinor in rules equals
 * adjustedMinor, cap included, per group. rules holds only lines that moved the price; empty means
 * the listed price stands.
 */
public record PricingGroupView(
        String tier,
        int seatCount,
        int baseMinor,
        int adjustedMinor,
        List<PriceLineView> rules
) {
}
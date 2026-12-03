package com.mohit.screenbook.pricing;

import java.util.List;

/**
 * What a seat costs and why. rules holds one line per rule, zero bands included, so "did not fire"
 * stays distinguishable from "did not exist yet". The API filters zeros out; the database keeps
 * them. Invariant: basePriceMinor plus every adjustmentMinor equals adjustedPriceMinor, cap
 * included.
 */
public record PriceBreakdown(
        int basePriceMinor,
        int adjustedPriceMinor,
        List<PriceRule> rules
) {
}
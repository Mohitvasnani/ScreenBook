package com.mohit.screenbook.pricing;

/**
 * A rule and its percentage, with no money. The seat map spans all three tiers and the rules are
 * percentages of each tier's own price, so each seat carries its own price. Checkout, where a hold
 * is one tier, gets money in PricingGroupView.
 */
public record PriceRateView(String code, String label, int basisPoints) {
}
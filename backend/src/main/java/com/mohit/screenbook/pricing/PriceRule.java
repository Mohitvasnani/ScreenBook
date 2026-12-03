package com.mohit.screenbook.pricing;

/**
 * One breakdown line: which rule, which band, what it cost. Both numbers are signed. label is
 * resolved copy, a snapshot of what the customer saw, so rewording a band later cannot change why
 * an old booking cost what it did.
 */
public record PriceRule(
        String code,
        String label,
        int basisPoints,
        int adjustmentMinor,
        int sortOrder
) {
}
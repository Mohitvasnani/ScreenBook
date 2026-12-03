package com.mohit.screenbook.pricing;

/**
 * One breakdown line as the API reports it. Field names are the JSON keys and must agree with
 * docs/api-contract.md. basisPoints is an integer (2000 is 20 percent). adjustmentMinor is that
 * percentage in money, worked out server side. Both are signed: a discount and the cap line are
 * negative.
 */
public record PriceLineView(
        String code,
        String label,
        int basisPoints,
        int adjustmentMinor
) {
}
package com.mohit.screenbook.hold;

import com.mohit.screenbook.pricing.PricingGroupView;


import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * expiresAt is authoritative and displayed; ttlSeconds lets the browser count down on its own
 * clock. One deadline for the whole hold, which expires and converts whole. seats are ordered by
 * row then number. totalMinor and pricing are computed server side so the client never decides what
 * a basket costs. Every price is the one quoted at claim time, which is what lets checkout promise
 * it is held.
 */
public record HoldResponse(
        UUID holdId,
        long showtimeId,
        List<HeldSeatView> seats,
        int totalMinor,
        String currency,
        List<PricingGroupView> pricingGroups,
        Instant expiresAt,
        long ttlSeconds
) {
}
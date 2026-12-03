package com.mohit.screenbook.hold;

import com.mohit.screenbook.pricing.PricingGroupView;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * HoldResponse plus current state, for GET /api/holds/{holdId}. One status for the whole hold.
 * ttlSeconds is time remaining, so a reload four minutes in shows one minute left. Prices and
 * breakdown are frozen at claim time, so a reload shows the original quote.
 */
public record HoldDetailResponse(
        UUID holdId,
        long showtimeId,
        List<HeldSeatView> seats,
        int totalMinor,
        String currency,
        List<PricingGroupView> pricingGroups,
        Instant expiresAt,
        long ttlSeconds,
        HoldStatus status
) {
}
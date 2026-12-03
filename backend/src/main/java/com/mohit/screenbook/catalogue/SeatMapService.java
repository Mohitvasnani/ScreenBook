package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.pricing.PriceBreakdown;
import com.mohit.screenbook.pricing.PriceRateView;
import com.mohit.screenbook.pricing.PricingRules;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.mohit.screenbook.pricing.ScreeningFacts;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * The seat map, priced, so it shows the number the checkout will quote. Prices are live, not
 * frozen: the promise begins when a hold exists.
 */
@Service
public class SeatMapService {

    private final SeatMapQuery seats;
    private final ShowtimeQuery showtimes;
    private final PricingRules pricing;
    private final Clock clock;

    SeatMapService(SeatMapQuery seats, ShowtimeQuery showtimes,
                   PricingRules pricing, Clock clock) {
        this.seats = seats;
        this.showtimes = showtimes;
        this.pricing = pricing;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public SeatMapResponse forShowtime(long showtimeId) {
        List<SeatView> rows = seats.rowsFor(showtimeId);

        // After rowsFor, which has already answered whether the screening exists. All reads share
        // one read-only transaction.
        List<Integer> aisleAfter = seats.layoutFor(showtimeId);
        ShowtimePricingInputs inputs = showtimes.pricingInputsFor(showtimeId);
        Instant now = clock.instant();

        // One breakdown per distinct listed price, so at most three, not 120. The rules are facts
        // about the screening, so tiers differ only in the base they scale.
        ScreeningFacts screening = inputs.facts();
        Map<Integer, PriceBreakdown> byBase = rows.stream()
                .map(SeatView::basePriceMinor)
                .distinct()
                .collect(Collectors.toMap(
                        base -> base,
                        base -> pricing.priceFor(base, screening, now)));

        List<SeatMapSeat> priced = rows.stream()
                .map(row -> new SeatMapSeat(
                        row.id(), row.rowLabel(), row.seatNumber(), row.status(),
                        row.tier(), row.tierName(),
                        row.basePriceMinor(),
                        byBase.get(row.basePriceMinor()).adjustedPriceMinor(),
                        row.currency()))
                .toList();

        return new SeatMapResponse(showtimeId, priced, aisleAfter, rates(byBase));
    }


    /**
     * Percentages are the same whatever the base, so any one breakdown answers for all. Zero bands
     * are dropped, as on the hold.
     */
    private static List<PriceRateView> rates(Map<Integer, PriceBreakdown> byBase) {
        return byBase.values().stream()
                .findFirst()
                .map(breakdown -> breakdown.rules().stream()
                        .filter(rule -> rule.basisPoints() != 0)
                        .map(rule -> new PriceRateView(
                                rule.code(), rule.label(), rule.basisPoints()))
                        .toList())
                .orElse(List.of());
    }
}
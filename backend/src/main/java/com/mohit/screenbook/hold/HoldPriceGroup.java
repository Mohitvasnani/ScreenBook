package com.mohit.screenbook.hold;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

import java.util.Objects;

/**
 * One tier on a hold, with its listed price frozen at claim time. @Embeddable like HoldSeat;
 * primary key (hold_id, tier). A hold can span tiers and rules are percentages of a base, so the
 * base is stored once per tier. Rule lines hang off this row by the composite foreign key (hold_id,
 * tier).
 */
@Embeddable
public class HoldPriceGroup {

    @Column(nullable = false, updatable = false)
    private String tier;

    @Column(name = "base_price_minor", nullable = false, updatable = false)
    private int basePriceMinor;

    protected HoldPriceGroup() {
        // Hibernate needs a no-arg constructor.
    }

    static HoldPriceGroup of(String tier, int basePriceMinor) {
        HoldPriceGroup group = new HoldPriceGroup();
        group.tier = tier;
        group.basePriceMinor = basePriceMinor;
        return group;
    }

    public String getTier() { return tier; }
    public int getBasePriceMinor() { return basePriceMinor; }

    /**
     * Identity is the tier alone, matching the primary key. Including the price would let the Set
     * hold elements Postgres rejects as duplicates.
     */
    @Override
    public boolean equals(Object other) {
        if (this == other) return true;
        if (!(other instanceof HoldPriceGroup that)) return false;
        return Objects.equals(tier, that.tier);
    }

    @Override
    public int hashCode() {
        return Objects.hash(tier);
    }
}
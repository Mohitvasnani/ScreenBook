package com.mohit.screenbook.hold;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

import java.util.Objects;

/**
 * One breakdown line for one tier, frozen onto a hold. Primary key (hold_id, tier, code). tier is
 * in the key because each tier gets its own copy of each rule: same percentage, different money.
 * label is stored, not looked up, because it is a snapshot of what the customer was shown.
 */
@Embeddable
public class HoldPriceRule {

    @Column(nullable = false, updatable = false)
    private String tier;

    @Column(nullable = false, updatable = false)
    private String code;

    @Column(nullable = false, updatable = false)
    private String label;

    @Column(name = "basis_points", nullable = false, updatable = false)
    private int basisPoints;

    @Column(name = "adjustment_minor", nullable = false, updatable = false)
    private int adjustmentMinor;

    @Column(name = "sort_order", nullable = false, updatable = false)
    private int sortOrder;

    protected HoldPriceRule() {
        // Hibernate needs a no-arg constructor.
    }

    static HoldPriceRule of(String tier, String code, String label,
                            int basisPoints, int adjustmentMinor, int sortOrder) {
        HoldPriceRule rule = new HoldPriceRule();
        rule.tier = tier;
        rule.code = code;
        rule.label = label;
        rule.basisPoints = basisPoints;
        rule.adjustmentMinor = adjustmentMinor;
        rule.sortOrder = sortOrder;
        return rule;
    }

    public String getTier() { return tier; }
    public String getCode() { return code; }
    public String getLabel() { return label; }
    public int getBasisPoints() { return basisPoints; }
    public int getAdjustmentMinor() { return adjustmentMinor; }
    public int getSortOrder() { return sortOrder; }

    /**
     * Identity is (tier, code), matching the primary key. Leaving tier out would make two tiers'
     * lines equal and the Set would drop one; including amounts would allow duplicates Postgres
     * rejects.
     */
    @Override
    public boolean equals(Object other) {
        if (this == other) return true;
        if (!(other instanceof HoldPriceRule that)) return false;
        return Objects.equals(tier, that.tier) && Objects.equals(code, that.code);
    }

    @Override
    public int hashCode() {
        return Objects.hash(tier, code);
    }
}
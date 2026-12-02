// Why a hold costs what it costs. Renders rows into the checkout's own <dl>, so it has no
// container of its own. One block per tier, since a hold across two tiers has two bases; a one-
// tier hold is one block with no heading. Figures are per-seat amounts times the tier's seat
// count, so the lines add up to the total charged.

import type { PricingGroup } from "@/types/api";
import { money } from "@/utils/format";
import { TIERS } from "@/utils/seatTiers";

import styles from "@/css/PriceBreakdown.module.css";

// 2000 basis points is 20%. Signed, because the cap line is negative.
function percent(basisPoints: number): string {
  const sign = basisPoints > 0 ? "+" : "-";
  return `${sign}${Math.abs(basisPoints) / 100}%`;
}

function signed(minor: number, currency: string): string {
  const sign = minor > 0 ? "+" : "-";
  return `${sign}${money(Math.abs(minor), currency)}`;
}

export function PriceBreakdown({
  groups,
  currency,
}: {
  groups: PricingGroup[];
  currency: string;
}) {
  // A heading per tier only when there is more than one.
  const showHeadings = groups.length > 1;

  return (
    <>
      {groups.map((group) => (
        <TierBlock
          key={group.tier}
          group={group}
          currency={currency}
          heading={showHeadings}
        />
      ))}
    </>
  );
}

function TierBlock({
  group,
  currency,
  heading,
}: {
  group: PricingGroup;
  currency: string;
  heading: boolean;
}) {
  const seats = group.seatCount === 1 ? "1 seat" : `${group.seatCount} seats`;

  return (
    <>
      {/* The tier's name and its subtotal, which the lines below add up to. */}
      {heading && (
        <div className={styles.heading}>
          <dt className={styles.label}>{TIERS[group.tier].label}</dt>
          <dd className={`${styles.amount} tnum`}>
            {money(group.adjustedMinor * group.seatCount, currency)}
          </dd>
        </div>
      )}

      <div className={styles.row}>
        <dt className={styles.label}>
          {seats} at {money(group.baseMinor, currency)}
        </dt>
        <dd className={`${styles.amount} tnum`}>
          {money(group.baseMinor * group.seatCount, currency)}
        </dd>
      </div>

      {/* Only rules that moved the price arrive here. An empty list leaves just the line above,
         the ordinary case, not a missing panel. */}
      {group.rules.map((rule) => (
        <div key={rule.code} className={styles.row}>
          <dt className={styles.label}>
            {rule.label}
            <span className={`${styles.percent} tnum`}>
              {percent(rule.basisPoints)}
            </span>
          </dt>
          <dd className={`${styles.amount} tnum`}>
            {signed(rule.adjustmentMinor * group.seatCount, currency)}
          </dd>
        </div>
      ))}
    </>
  );
}
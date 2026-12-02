// Why every price on this seat map is above its listed figure. Percentages only: the map spans
// three tiers and each rule is a percentage of its own tier's price, so one money figure would be
// wrong for two of them. Labels are the server's copy as sent, so the seat map and the receipt
// describe a rule the same way.

   import type { PriceRate } from "@/types/api";

   import styles from "@/css/PriceRateNotice.module.css";
   
   // 2000 basis points is 20%. Signed, because a discount band would be negative.
   const percent = (basisPoints: number): string =>
     `${basisPoints > 0 ? "+" : "-"}${Math.abs(basisPoints) / 100}%`;
   
   export function PriceRateNotice({ rules }: { rules: PriceRate[] }) {
     // Nothing firing is the ordinary case: every seat is at its listed price. An empty panel
     // would imply otherwise.
     if (rules.length === 0) return null;
   
     return (
       <div className={styles.root}>
         <p className={styles.label}>Prices are higher than usual</p>
         <ul className={styles.rules}>
           {rules.map((rule) => (
             <li key={rule.code} className={styles.rule}>
               {rule.label}
               <span className={`${styles.percent} tnum`}>{percent(rule.basisPoints)}</span>
             </li>
           ))}
         </ul>
         <p className={styles.note}>
           Hold your seats and the price stops moving.
         </p>
       </div>
     );
   }
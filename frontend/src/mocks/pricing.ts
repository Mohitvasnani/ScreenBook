// A second implementation of the backend's PricingRules for demo mode. They can drift, which is
// accepted because the deployed demo runs on mock and the DEMO badge says so. Bands mirror
// screenbook.pricing.*; change one, change both.

   import type { PriceLine, PriceRate, Pricing, Tier } from "@/types/api";

   import { localDateIso ,localHourAndDay } from "./zones";
   
   export type HallClass = "STANDARD" | "LUXURY";
   
   // Stands in for hall_class_tier_price, keyed on currency since V17. Two ladders, never
   // converted: INR in paise (V12), GBP in pence (V18). The UK ladder is flatter, 1.8x against
   // 2.5x, on purpose. Keyed by currency string so a third currency needs no type change.
   export const LISTED_PRICE_MINOR: Record<
     string,
     Record<HallClass, Record<Tier, number>>
   > = {
     INR: {
       STANDARD: { NORMAL: 20_000, PREMIUM: 35_000, EXECUTIVE: 50_000 },
       LUXURY: { NORMAL: 30_000, PREMIUM: 55_000, EXECUTIVE: 80_000 },
     },
     GBP: {
       STANDARD: { NORMAL: 900, PREMIUM: 1_300, EXECUTIVE: 1_600 },
       LUXURY: { NORMAL: 1_400, PREMIUM: 1_900, EXECUTIVE: 2_500 },
     },
   };
   
   // A missing currency would make every seat cost NaN and render blank, so fail loudly. The
   // server closes this with a foreign key.
   export function listedPrice(
     currency: string,
     hallClass: HallClass,
     tier: Tier,
   ): number {
     const ladder = LISTED_PRICE_MINOR[currency];
     if (!ladder) throw new Error(`No price ladder for currency ${currency}.`);
     return ladder[hallClass][tier];
   }
   
   const BANDS = {
     occupancy: {
       nearlyFullPercent: 80,
       nearlyFullBp: 2000,
       halfFullPercent: 50,
       halfFullBp: 1000,
     },
     leadTime: { imminentHours: 6, imminentBp: 1000, soonHours: 48, soonBp: 500 },
     evening: { fromHour: 17, toHour: 22, bp: 500 },
     // 5 is Friday, 6 is Saturday, matching Date.getUTCDay.
          // 5 is Friday, 6 is Saturday, matching Date.getUTCDay.
     weekend: { days: [5, 6], bp: 500 },
     // Mirrors screenbook.pricing.weeks-since-release. previewBp is for a screening before the
     // film is out, a premiere rather than a clamped negative. The week counts are exclusive
     // upper bounds.
     weeksSinceRelease: {
       previewBp: 1500,
       openingBp: 1000,
       recentBp: 500,
       openingWeeks: 1,
       recentWeeks: 4,
     },
     // 2000 + 1000 + 500 + 500 + 1500. Raised from 4000 with the fifth rule, so the cap stays a
     // backstop.
     maxAdjustmentBp: 5500,
   };
   
   // Half away from zero, in integers. 10000 basis points is 100%.
   export function applyBp(baseMinor: number, basisPoints: number): number {
     const n = baseMinor * basisPoints;
     return n >= 0
       ? Math.floor((n + 5_000) / 10_000)
       : -Math.floor((-n + 5_000) / 10_000);
   }
   
   function line(
     code: PriceLine["code"],
     label: string,
     basisPoints: number,
     baseMinor: number,
   ): PriceLine {
     return { code, label, basisPoints, adjustmentMinor: applyBp(baseMinor, basisPoints) };
   }
   
   function occupancyLine(baseMinor: number, taken: number, total: number): PriceLine {
     const percent = total <= 0 ? 0 : Math.floor((taken * 100) / total);
     const { nearlyFullPercent, nearlyFullBp, halfFullPercent, halfFullBp } = BANDS.occupancy;
   
     if (percent >= nearlyFullPercent) {
       return line("OCCUPANCY", "Nearly full", nearlyFullBp, baseMinor);
     }
     if (percent >= halfFullPercent) {
       return line("OCCUPANCY", "Filling up", halfFullBp, baseMinor);
     }
     return line("OCCUPANCY", "Quiet", 0, baseMinor);
   }
   
   function leadTimeLine(baseMinor: number, startsAt: Date, now: Date): PriceLine {
     const hours = Math.floor((startsAt.getTime() - now.getTime()) / 3_600_000);
     const { imminentHours, imminentBp, soonHours, soonBp } = BANDS.leadTime;
   
     if (hours < imminentHours) {
       return line("LEAD_TIME", `Under ${imminentHours} hours to showtime`, imminentBp, baseMinor);
     }
     if (hours < soonHours) {
       return line("LEAD_TIME", `Under ${soonHours} hours to showtime`, soonBp, baseMinor);
     }
     return line("LEAD_TIME", "Plenty of time", 0, baseMinor);
   }
   
   // Evening and weekend depend on the time where the cinema is, so the zone is an argument. A
   // fixed IST offset would call a 19:00 Liverpool show a small-hours one. The server still reads
   // screenbook.pricing.zone, so for now the mock is the more correct of the two.
   function timeOfDayLine(baseMinor: number, startsAt: Date, timeZone: string): PriceLine {
     const { hour } = localHourAndDay(startsAt, timeZone);
     const evening = hour >= BANDS.evening.fromHour && hour <= BANDS.evening.toHour;
     return evening
       ? line("TIME_OF_DAY", "Evening show", BANDS.evening.bp, baseMinor)
       : line("TIME_OF_DAY", "Daytime show", 0, baseMinor);
   }
   
   function dayOfWeekLine(baseMinor: number, startsAt: Date, timeZone: string): PriceLine {
     const { day } = localHourAndDay(startsAt, timeZone);
     return BANDS.weekend.days.includes(day)
       ? line("DAY_OF_WEEK", "Weekend", BANDS.weekend.bp, baseMinor)
       : line("DAY_OF_WEEK", "Weekday", 0, baseMinor);
   }

      // How old the film is on the day shown, mirroring the server's weeksSinceReleaseLine. Dates
      // are YYYY-MM-DD, so before-release is a string comparison. The preview guard compares
      // dates, not week counts, because Math.trunc makes a film out tomorrow 0 weeks old, not -1.
   function weeksSinceReleaseLine(
     baseMinor: number,
     releasedOn: string | null,
     startsAt: Date,
     timeZone: string,
   ): PriceLine {
     const band = BANDS.weeksSinceRelease;
   
     if (!releasedOn) {
       return line("WEEKS_SINCE_RELEASE", "Release date unknown", 0, baseMinor);
     }
   
     const screeningDate = localDateIso(startsAt, timeZone);
     if (screeningDate < releasedOn) {
       return line("WEEKS_SINCE_RELEASE", "Preview", band.previewBp, baseMinor);
     }
   
     const days = Math.round(
       (Date.parse(screeningDate) - Date.parse(releasedOn)) / 86_400_000,
     );
     const weeks = Math.trunc(days / 7);
   
     if (weeks < band.openingWeeks) {
       return line(
         "WEEKS_SINCE_RELEASE",
         `Under ${band.openingWeeks} weeks since release`,
         band.openingBp,
         baseMinor,
       );
     }
     if (weeks < band.recentWeeks) {
       return line(
         "WEEKS_SINCE_RELEASE",
         `Under ${band.recentWeeks} weeks since release`,
         band.recentBp,
         baseMinor,
       );
     }
     return line("WEEKS_SINCE_RELEASE", "Long run", 0, baseMinor);
   }
   
   // Every rule returns a line, zero bands included, as the server stores them. visibleRules is
   // what the API sends.
   export function priceFor(
     baseMinor: number,
     seatsTaken: number,
     seatsTotal: number,
     startsAt: Date,
     now: Date,
         timeZone: string,
     // YYYY-MM-DD, or null when the release date is unknown. The caller resolves it from the mock
     // film table, since the API sends the price and not its inputs.
     releasedOn: string | null,
   ): Pricing {
     const rules: PriceLine[] = [
       occupancyLine(baseMinor, seatsTaken, seatsTotal),
       leadTimeLine(baseMinor, startsAt, now),
       timeOfDayLine(baseMinor, startsAt, timeZone),
       dayOfWeekLine(baseMinor, startsAt, timeZone),
       weeksSinceReleaseLine(baseMinor, releasedOn, startsAt, timeZone),
     ];
   
     const totalBp = rules.reduce((sum, rule) => sum + rule.basisPoints, 0);
     let totalAdjustment = rules.reduce((sum, rule) => sum + rule.adjustmentMinor, 0);
   
     if (totalBp > BANDS.maxAdjustmentBp) {
       // The cap is a line, and its amount is the difference, so the lines still sum exactly to
       // the price charged.
       const capped = applyBp(baseMinor, BANDS.maxAdjustmentBp);
       rules.push({
         code: "CAP",
         label: "Capped",
         basisPoints: BANDS.maxAdjustmentBp - totalBp,
         adjustmentMinor: capped - totalAdjustment,
       });
       totalAdjustment = capped;
     }
   
     return { baseMinor, adjustedMinor: baseMinor + totalAdjustment, rules };
   }
   
   // Only the lines that moved the price. Zero bands stay in the breakdown but a customer does
   // not need to read them.
   export const visibleRules = (pricing: Pricing): PriceLine[] =>
     pricing.rules.filter((rule) => rule.basisPoints !== 0);
   
   // The seat map spans three tiers, so it reports percentages and each seat carries its own
   // money.
   export const asRates = (pricing: Pricing): PriceRate[] =>
     visibleRules(pricing).map(({ code, label, basisPoints }) => ({ code, label, basisPoints }));
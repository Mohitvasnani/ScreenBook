// In-memory stand-in for the Postgres schema in demo mode. It mirrors docs/api-contract.md, so
// swapping in the real API changes no component code. State lives in module scope: it survives
// client navigation and resets on a full reload.

   import { HOLD_TTL_SECONDS } from "@/services/apiConfig";
   import type {
     BookedSeat,
     Booking,
     PriceRate,
       Pricing,
  PricingGroup,
     Seat,
     SeatStatus,
     FilmSuggestion,
     Showtime,
     Tier,
     UnavailableSeat,
     NearestCinema,
     CinemasWithin,
     PriceLine,
   } from "@/types/api";
   
   import { CINEMAS, cinemaById, type MockCinema } from "./cinemas";
   import { asRates, type HallClass, listedPrice, priceFor, visibleRules } from "./pricing";
   import { localInstant } from "./zones";
   
   const ROWS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"] as const;
   const SEATS_PER_ROW = 12;
   const SEAT_ID_BASE = 1000;
   
   // One room shape for every mock house, 10 rows of 12. Real screens have three layouts, and the
   // mock reports its own through AISLE_AFTER.
   export const AISLE_AFTER = [3, 9];
   
   // Seats
   
   // Stands in for the seat_tier table (V6). Prices come per hall class and tier since V12, not
   // from one global uplift.
   const SEAT_TIERS: Record<Tier, { displayName: string }> = {
     NORMAL: { displayName: "Normal" },
     PREMIUM: { displayName: "Premium" },
     EXECUTIVE: { displayName: "Executive" },
   };
   
   // Stands in for screen.hall_class (V12). Screen 4 is the recliner hall.
   const HALL_CLASS_BY_SCREEN: Record<number, HallClass> = {
     1: "STANDARD",
     2: "STANDARD",
     3: "STANDARD",
     4: "LUXURY",
   };
   
   const hallClassOf = (screenName: string): HallClass =>
     HALL_CLASS_BY_SCREEN[Number(screenName.replace("Screen ", ""))] ?? "STANDARD";
   
   // The only place a tier is derived from a row letter. It stands in for V6's seed.
   function tierForRow(rowLabel: string): Tier {
     if (rowLabel <= "E") return "NORMAL";
     if (rowLabel <= "H") return "PREMIUM";
     return "EXECUTIVE";
   }
   
   export interface SeatPosition {
     id: number;
     rowLabel: string;
     seatNumber: number;
     tier: Tier;
   }
   
   // One seat table for every screen at every cinema. Nothing is stored against a seat: status is
   // always about a seat and a showtime together.
   export const SEATS: SeatPosition[] = ROWS.flatMap((rowLabel, rowIndex) =>
     Array.from({ length: SEATS_PER_ROW }, (_, i) => ({
       id: SEAT_ID_BASE + rowIndex * SEATS_PER_ROW + (i + 1),
       rowLabel,
       seatNumber: i + 1,
       tier: tierForRow(rowLabel),
     })),
   );
   
   export const SEATS_TOTAL = SEATS.length;
   
   export function seatById(seatId: number): SeatPosition | undefined {
     return SEATS.find((s) => s.id === seatId);
   }
   
   // SEATS is built row by row, so filtering it gives reading order. The real API gets the same
   // from ORDER BY row_label, seat_number.
   export const seatsInOrder = (seatIds: number[]): SeatPosition[] =>
     SEATS.filter((seat) => seatIds.includes(seat.id));
   
   // Showtimes
   
   // MockShowtime is Showtime, since cinemaId is in the contract. The alias names the intent:
   // this module reads cinemaId to find a screening's zone and currency.
   type MockShowtime = Showtime;
   
   // Films are invented, so there are no studio posters to worry about.
   const isoDateDaysAgo = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10); // "YYYY-MM-DD"
};

const FILMS = [
  {
    title: "Hope",
    runtime: 157,
    posterPath: "/6VY1ZKgpsc8CfGsQcCGiYEgHdH0.jpg",
    releasedOn: isoDateDaysAgo(0),   // opening week
  },
  {
    title: "Godzilla Minus Zero",
    runtime: 135,
    posterPath: "/hSmIJluOJmTWvJs4d7kHRxjc8s8.jpg",
    releasedOn: isoDateDaysAgo(14),  // recent
  },
  {
    title: "Ebenezer",
    runtime: 115,
    posterPath: "/6H2N59jJW1hZEzn2ZdrMvJw5vNI.jpg",
    releasedOn: isoDateDaysAgo(90),  // older release
  },
];

// The films as the suggest endpoint returns them. Ids are position in FILMS plus one, which is
// stable because FILMS is constant. Every mock film shows in both countries, so no region is
// modelled.
const OVERVIEWS = [
  "A police chief and an officer investigate a creature in a remote village.",
  "Two years after the war, a new threat arrives and there is no third time.",
  "An elderly miser is visited by three spirits and gets a second chance.",
];

export const MOCK_FILMS: FilmSuggestion[] = FILMS.map((film, index) => ({
  id: index + 1,
  title: film.title,
  posterPath: film.posterPath,
  overview: OVERVIEWS[index],
  runtimeMinutes: film.runtime,
}));

const RELEASED_ON_BY_TITLE = new Map(
  FILMS.map((film) => [film.title, film.releasedOn] as const),
);
   // Chosen so every pricing rule is reachable: weekday daytime fires nothing, evenings fire the
   // evening band, Friday and Saturday add the weekend band. Ordered by screen, so a screening's
   // position, and the id built from it, is stable whatever the cinema's size.
   const SLOTS = [
     { film: 0, screen: 1, hour: 10, minute: 0 },
     { film: 0, screen: 1, hour: 13, minute: 20 },
     { film: 0, screen: 1, hour: 19, minute: 10 },
     { film: 1, screen: 2, hour: 12, minute: 10 },
     { film: 1, screen: 2, hour: 18, minute: 20 },
     { film: 1, screen: 2, hour: 21, minute: 40 },
     { film: 2, screen: 3, hour: 11, minute: 20 },
     { film: 2, screen: 3, hour: 17, minute: 10 },
     { film: 2, screen: 4, hour: 14, minute: 40 },
     { film: 0, screen: 4, hour: 20, minute: 20 },
   ];
   
   // Today and the next ten days, matching the real booking window (seed.days = 11, counting
   // today).
   export const MOCK_DAYS = 11;

   function showtimesAt(cinema: MockCinema): MockShowtime[] {
     return Array.from({ length: MOCK_DAYS }, (_, day) => day).flatMap((day) =>
       SLOTS.flatMap((slot, index) => {
       if (slot.screen > cinema.screens) return [];
   
       // This slot on day N in the cinema's own clock: today's date there, a wall-clock reading
       // on it, then a real instant. Same three steps as V13 and the seeder.
       const startsAt = localInstant(cinema.timezone, day, slot.hour, slot.minute);

       // Slots already past today are skipped, as in the seeder.
       if (startsAt.getTime() <= Date.now()) return [];
   
       return [
         {
           // Cinema in the hundreds, slot in the units, so an id in a URL says which cinema it
           // belongs to. Stable across reloads, which the seeded occupancy depends on.
           id: cinema.id * 10_000 + day * 100 + index + 1,
           cinemaId: cinema.id,
                      filmTitle: FILMS[slot.film].title,
           posterPath: FILMS[slot.film].posterPath,
           screenName: `Screen ${slot.screen}`,
           startsAt: startsAt.toISOString(),
           runtimeMinutes: FILMS[slot.film].runtime,
           // Prices depend on how full the house is, so they are worked out per request in the
           // handler.
           basePriceMinor: 0,
           priceMinor: 0,
           currency: cinema.currency,
           seatsAvailable: 0,
           seatsTotal: SEATS_TOTAL,
         },
       ];
     }));
   }
   
   export const SHOWTIMES: MockShowtime[] = CINEMAS.flatMap(showtimesAt);
   
   export function findShowtime(showtimeId: number): MockShowtime | undefined {
     return SHOWTIMES.find((s) => s.id === showtimeId);
   }
   
   export const showtimesForCinema = (cinemaId: number): MockShowtime[] =>
     SHOWTIMES.filter((s) => s.cinemaId === cinemaId);
   
   // Both lists come from CINEMAS, so a screening without a cinema is impossible and a fallback
   // would only hide a bug.
   function zoneOf(showtime: MockShowtime): string {
     const cinema = cinemaById(showtime.cinemaId);
     if (!cinema) throw new Error(`Showtime ${showtime.id} has no cinema.`);
     return cinema.timezone;
   }
   
   // The listed price before any rule. Stands in for the join to hall_class_tier_price, which is
   // keyed on currency since V17, so a Liverpool seat is never priced in paise.
   export function listedPriceMinor(showtime: MockShowtime, seat: SeatPosition): number {
     return listedPrice(showtime.currency, hallClassOf(showtime.screenName), seat.tier);
   }
   
   // Pre-existing occupancy
   
   // Every cinema's fifth slot is seeded full, so a sold-out card shows wherever a viewer lands.
   // A single-screen house has none, which is honest.
   const isSoldOut = (showtimeId: number) => showtimeId % 100 === 5;
   
   // Derived from ids, not random, so a reload shows the same cinema.
   function seededBooked(showtimeId: number, seatId: number): boolean {
     if (isSoldOut(showtimeId)) return true;
     return (seatId * 7 + showtimeId * 13) % 11 < 3;
   }
   
   // Other people's live holds. Permanent, since nobody is there to let them lapse.
   function seededHeld(showtimeId: number, seatId: number): boolean {
     return !seededBooked(showtimeId, seatId) && (seatId * 5 + showtimeId * 3) % 17 === 0;
   }
   
   export interface HoldRecord {
     holdId: string;
     showtimeId: number;
     // The hold is the unit: it expires and converts whole, so there is no per-seat state.
     seatIds: number[];
       pricingByTier: Map<Tier, Pricing>;
     expiresAt: number; // epoch ms
     convertedAt: number | null;
   }
   
   const holds = new Map<string, HoldRecord>();
   const bookings = new Map<string, Booking>();
   const bookedKeys = new Set<string>(); // "showtimeId:seatId" booked this session
   
   const key = (showtimeId: number, seatId: number) => `${showtimeId}:${seatId}`;
   
   export const getHoldRecord = (holdId: string) => holds.get(holdId);
   export const getBooking = (reference: string) => bookings.get(reference);

   
// What one seat on this hold costs: its tier's adjusted price, frozen when the hold was claimed.
export function priceOfSeat(hold: HoldRecord, seat: SeatPosition): number {
  return hold.pricingByTier.get(seat.tier)!.adjustedMinor;
}

// One group per tier on the hold, cheapest first, as the server reports it. Zero bands are
// filtered out here.
export function pricingGroupsOf(hold: HoldRecord, seats: SeatPosition[]): PricingGroup[] {
  return [...hold.pricingByTier.entries()]
    .map(([tier, pricing]) => ({
      ...pricing,
      tier,
      seatCount: seats.filter((seat) => seat.tier === tier).length,
      rules: visibleRules(pricing),
    }))
    .sort((a, b) => a.baseMinor - b.baseMinor || a.tier.localeCompare(b.tier));
}
   
   function isBooked(showtimeId: number, seatId: number): boolean {
     return bookedKeys.has(key(showtimeId, seatId)) || seededBooked(showtimeId, seatId);
   }
   
   function activeHold(showtimeId: number, seatId: number): HoldRecord | undefined {
     const now = Date.now();
     for (const hold of holds.values()) {
       if (
         hold.showtimeId === showtimeId &&
         hold.seatIds.includes(seatId) &&
         hold.convertedAt === null &&
         hold.expiresAt > now
       ) {
         return hold;
       }
     }
     return undefined;
   }
   
   // HELD is never stored against a seat. It is worked out per request from bookings and
   // unexpired holds, so a hold expires with no timer or cleanup job. Same rule as the
   // seat_availability view.
   export function seatStatus(showtimeId: number, seatId: number): SeatStatus {
     if (isBooked(showtimeId, seatId)) return "BOOKED";
     if (seededHeld(showtimeId, seatId)) return "HELD";
     if (activeHold(showtimeId, seatId)) return "HELD";
     return "AVAILABLE";
   }
   
   export function seatsAvailableFor(showtimeId: number): number {
     return SEATS.reduce(
       (n, seat) => n + (seatStatus(showtimeId, seat.id) === "AVAILABLE" ? 1 : 0),
       0,
     );
   }
   
   // Pricing
   
   // Booked plus held, which is what the occupancy rule counts. Stands in for showtime_occupancy.
   export function seatsTakenFor(showtimeId: number): number {
     return SEATS_TOTAL - seatsAvailableFor(showtimeId);
   }
   
   export function pricingFor(showtime: MockShowtime, baseMinor: number): Pricing {
     return priceFor(
       baseMinor,
       seatsTakenFor(showtime.id),
       SEATS_TOTAL,
       new Date(showtime.startsAt),
       new Date(),
       // The cinema's own zone, not one global value, since 19:10 is an evening show in both
       // Liverpool and Jaipur.
          zoneOf(showtime),
       RELEASED_ON_BY_TITLE.get(showtime.filmTitle) ?? null,
     );
   }
   
   // The handler checks the showtime first, so this empty case exists only for the type.
   export function seatMapFor(showtimeId: number): Seat[] {
     const showtime = findShowtime(showtimeId);
     if (!showtime) return [];
   
     // One pricing call per distinct listed price (three for a house of 120). The rules are about
     // the screening; only the base differs between tiers.
     const byBase = new Map<number, Pricing>();
   
     return SEATS.map((seat) => {
       const baseMinor = listedPriceMinor(showtime, seat);
       if (!byBase.has(baseMinor)) byBase.set(baseMinor, pricingFor(showtime, baseMinor));
   
       return {
         id: seat.id,
         rowLabel: seat.rowLabel,
         seatNumber: seat.seatNumber,
         status: seatStatus(showtimeId, seat.id),
         tier: seat.tier,
         tierName: SEAT_TIERS[seat.tier].displayName,
         basePriceMinor: baseMinor,
         priceMinor: byBase.get(baseMinor)!.adjustedMinor,
         currency: showtime.currency,
       };
     });
   }
   
   // The cheapest listed seat in this house, the base for the from price and the rate panel.
   const cheapestListed = (showtime: MockShowtime): number =>
     listedPrice(showtime.currency, hallClassOf(showtime.screenName), "NORMAL");
   
   // The percentages for the whole map. Any tier's breakdown gives them, since only the base
   // differs.
   export function priceRatesFor(showtimeId: number): PriceRate[] {
     const showtime = findShowtime(showtimeId);
     if (!showtime) return [];
     return asRates(pricingFor(showtime, cheapestListed(showtime)));
   }
   
   // The cheapest seat actually on sale, for the showtimes list.
   export function fromPriceFor(showtimeId: number): {
     basePriceMinor: number;
     priceMinor: number;
   } {
     const showtime = findShowtime(showtimeId);
     if (!showtime) return { basePriceMinor: 0, priceMinor: 0 };
     const cheapest = cheapestListed(showtime);
     return {
       basePriceMinor: cheapest,
       priceMinor: pricingFor(showtime, cheapest).adjustedMinor,
     };
   }

      // The mock's CinemaListService: the cheapest price on sale per cinema in the window, taken
      // over pricingFor's output and not the base price, because the rules move it. No screening
      // in the window keeps null, since no price and a zero price differ.
   export function priceCinemas(
     rows: NearestCinema[],
     windowHours: number,
   ): NearestCinema[] {
     const now = Date.now();
     const until = now + windowHours * 60 * 60 * 1000;

     return rows.map((row) => {
       const prices = showtimesForCinema(row.id)
         .filter((showtime) => {
           const startsAt = Date.parse(showtime.startsAt);
           return startsAt > now && startsAt <= until;
         })
         .map(
           (showtime) =>
             pricingFor(showtime, cheapestListed(showtime)).adjustedMinor,
         );

       return {
         ...row,
         fromPriceMinor: prices.length === 0 ? null : Math.min(...prices),
       };
     });
   }
   
   // Writes
   
   export type HoldOutcome =
     | { ok: true; hold: HoldRecord; seats: SeatPosition[] }
     | { ok: false; reason: "no-such-showtime" }
     | { ok: false; reason: "no-such-seat"; seatId: number }
     | { ok: false; reason: "unavailable"; unavailable: UnavailableSeat[] };
   
   // All or nothing: every seat is checked before anything is written, so a losing claim leaves
   // no hold.
   export function createHold(showtimeId: number, seatIds: number[]): HoldOutcome {
     const showtime = findShowtime(showtimeId);
     if (!showtime) return { ok: false, reason: "no-such-showtime" };
   
     for (const seatId of seatIds) {
       if (!seatById(seatId)) return { ok: false, reason: "no-such-seat", seatId };
     }
   
     const unavailable: UnavailableSeat[] = seatsInOrder(seatIds)
       .map((seat) => ({ seat, status: seatStatus(showtimeId, seat.id) }))
       .filter(({ status }) => status !== "AVAILABLE")
       .map(({ seat, status }) => ({
         seatId: seat.id,
         rowLabel: seat.rowLabel,
         seatNumber: seat.seatNumber,
         status,
       }));
   
     if (unavailable.length > 0) return { ok: false, reason: "unavailable", unavailable };
   
     const seats = seatsInOrder([...seatIds].sort((a, b) => a - b));
   
       // Priced before the hold is written, so the request's own seats are not in its own
       // occupancy. One breakdown per tier: the percentages are shared, the money is not.
  const pricingByTier = new Map<Tier, Pricing>();
  for (const seat of seats) {
    if (!pricingByTier.has(seat.tier)) {
      pricingByTier.set(seat.tier, pricingFor(showtime, listedPriceMinor(showtime, seat)));
    }
  }

  const hold: HoldRecord = {
    // v4 here. The real service issues v7 so the index stays time-ordered.
    holdId: crypto.randomUUID(),
    showtimeId,
    seatIds: seats.map((seat) => seat.id),
    pricingByTier,
    expiresAt: Date.now() + HOLD_TTL_SECONDS * 1000,
    convertedAt: null,
  };
     holds.set(hold.holdId, hold);
     return { ok: true, hold, seats };
   }
   
   export type ReleaseOutcome =
     | { ok: true }
     | { ok: false; reason: "no-such-hold" | "already-converted" };
   
   // Expiring the hold in the past frees every seat on it, because status is derived from it.
   export function releaseHold(holdId: string): ReleaseOutcome {
     const hold = holds.get(holdId);
     if (!hold) return { ok: false, reason: "no-such-hold" };
     if (hold.convertedAt !== null) return { ok: false, reason: "already-converted" };
     hold.expiresAt = Date.now() - 1;
     return { ok: true };
   }
   
   export type BookingOutcome =
     | { ok: true; booking: Booking }
     | { ok: false; reason: "no-such-hold" | "expired" | "already-converted" };
   
   export function createBooking(holdId: string): BookingOutcome {
     const hold = holds.get(holdId);
     if (!hold) return { ok: false, reason: "no-such-hold" };
     if (hold.convertedAt !== null) return { ok: false, reason: "already-converted" };
     if (hold.expiresAt <= Date.now()) return { ok: false, reason: "expired" };
   
     const showtime = findShowtime(hold.showtimeId);
     const seats = seatsInOrder(hold.seatIds);
     if (!showtime || seats.length !== hold.seatIds.length) {
       return { ok: false, reason: "no-such-hold" };
     }
   
     hold.convertedAt = Date.now();
     for (const seat of seats) {
       bookedKeys.add(key(hold.showtimeId, seat.id));
     }
   
     // The price comes off the hold, never recomputed: occupancy is an input, and the house may
     // have filled since the customer picked. No stored total; it is the sum of the lines.
     const bookedSeats: BookedSeat[] = seats.map((seat) => ({
       rowLabel: seat.rowLabel,
       seatNumber: seat.seatNumber,
       tier: seat.tier,
             pricePaidMinor: priceOfSeat(hold, seat),
     }));
   
     const booking: Booking = {
       bookingReference: newBookingReference(),
       showtimeId: showtime.id,
       filmTitle: showtime.filmTitle,
       screenName: showtime.screenName,
       startsAt: showtime.startsAt,
       seats: bookedSeats,
       totalPaidMinor: bookedSeats.reduce((sum, seat) => sum + seat.pricePaidMinor, 0),
       currency: showtime.currency,
       bookedAt: new Date().toISOString(),
     };
     bookings.set(booking.bookingReference, booking);
     return { ok: true, booking };
   }
   
   // No I, L, O, U, 0 or 1, so the code survives being read out over a phone.
   const REFERENCE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
   
   function newBookingReference(): string {
     const bytes = crypto.getRandomValues(new Uint8Array(6));
     const code = Array.from(
       bytes,
       (b) => REFERENCE_ALPHABET[b % REFERENCE_ALPHABET.length],
     ).join("");
     return `SB-${code}`;
   }
   
   export function remainingSeconds(expiresAt: number): number {
     return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
   }
   
   // Idempotency keys
   
   // Mirrors the idempotency_key table. No in-progress state, since JavaScript handles one
   // request at a time here.
   const idempotencyKeys = new Map<string, { requestHash: string; reference: string }>();
   
   export const findIdempotency = (idempotencyKey: string) =>
     idempotencyKeys.get(idempotencyKey);
   
   export const rememberIdempotency = (
     idempotencyKey: string,
     requestHash: string,
     reference: string,
   ) => idempotencyKeys.set(idempotencyKey, { requestHash, reference });
// Mock implementation of docs/api-contract.md, running in a service worker so fetch calls are
// intercepted. Status codes and error bodies match the contract, so replacing it with Spring
// changes no component.

   import { delay, http, HttpResponse } from "msw";

   import { HOLD_TTL_SECONDS, MAX_SEATS_MEMBER } from "@/services/apiConfig";
   import { PROBLEM_BASE, type ProblemDetail } from "@/services/problemDetails";
   import type {
    Cinema,
    CinemaCity,
    CinemaDetail,
    CinemasWithin,
    HeldSeat,
    Hold,
    HoldDetail,
    HoldStatus,
    NearestCinema,
    SeatMap,
    FilmSuggestion,
    Showtime,
    ShowtimeDay,
    UnavailableSeat,
  } from "@/types/api";
  import { dateAt } from "@/utils/format";
  import { MOCK_FILMS } from "./db";
  import { CINEMAS, cinemaById, nearest, toDetail, toSummary, cities, within } from "./cinemas";
  import {
    createBooking,
    AISLE_AFTER,
    createHold,
    findIdempotency,
    findShowtime,
    fromPriceFor,
    getBooking,
    getHoldRecord,
    priceRatesFor,
    rememberIdempotency,
    releaseHold,
    remainingSeconds,
    seatMapFor,
    seatsAvailableFor,
    seatsInOrder,
    showtimesForCinema,
    type SeatPosition,
    priceCinemas,
      type HoldRecord,
  priceOfSeat,
  pricingGroupsOf,
  } from "./db";
   
   
   // Enough latency that loading states are real.
   const LATENCY_MS = 180;
      // Mirrors screenbook.cinemas.nearest-default-results and nearest-max-results in
      // application.properties. Change one, change both.
      const NEAREST_DEFAULT = 5;
      const NEAREST_MAX = 20;
            // Mirrors screenbook.cinemas.within-default-metres, within-max-metres and from-price-
            // window-hours. Change one, change both.
      const WITHIN_DEFAULT = 10_000;
      const WITHIN_MAX = 50_000;
      const FROM_PRICE_WINDOW_HOURS = 24;

      // Spring's own 400, not one of our problem types: a missing or unparseable query parameter
      // never reaches a controller. Reproduced exactly, so demo mode exercises the client's
      // unknown-slug path.
      const badRequest = (instance: string, detail: string) =>
        problemResponse({
          type: "about:blank",
          title: "Bad Request",
          status: 400,
          detail,
          instance,
        });
   
   function problem(
     slug: string,
     status: number,
     title: string,
     detail: string,
     instance: string,
     extra: Record<string, unknown> = {},
   ): ProblemDetail {
     return { type: `${PROBLEM_BASE}/${slug}`, title, status, detail, instance, ...extra };
   }
   
   const problemResponse = (body: ProblemDetail) =>
     HttpResponse.json(body, {
       status: body.status,
       headers: { "Content-Type": "application/problem+json" },
     });
   
   const notFound = (instance: string, detail: string) =>
     problemResponse(problem("not-found", 404, "Not found", detail, instance));
   
   const invalid = (instance: string, detail: string) =>
     problemResponse(problem("validation-failed", 422, "Validation failed", detail, instance));
   
   // Every seat on a hold carries the price frozen when it was claimed, because the house fills
   // while a customer is at checkout. Each seat has its own tier's price.
function heldSeats(seats: SeatPosition[], hold: HoldRecord): HeldSeat[] {
  return seats.map((seat) => ({
    seatId: seat.id,
    rowLabel: seat.rowLabel,
    seatNumber: seat.seatNumber,
    tier: seat.tier,
    priceMinor: priceOfSeat(hold, seat),
  }));
}
   
   const totalOf = (seats: HeldSeat[]) =>
     seats.reduce((sum, seat) => sum + seat.priceMinor, 0);
   
   // Reads naturally for one seat or several, matching the service.
   function unavailableDetail(requested: number, lost: UnavailableSeat[]): string {
     if (requested === 1) {
       return `Seat ${lost[0].rowLabel}${lost[0].seatNumber} is already held or booked for this showtime.`;
     }
     return `${lost.length} of the ${requested} seats you chose have just gone.`;
   }
   
   
   export const handlers = [
       // country is an optional filter. An unrecognised code is an empty list, not a 400,
       // matching CinemaQuery.inCountry: cinema.country is a foreign key, so the database defines
       // which codes exist.
    http.get("/api/cinemas", async ({ request }) => {
      await delay(LATENCY_MS);

      const params = new URL(request.url).searchParams;
      const country = params.get("country");
      const filmId = params.get("filmId");

      // filmId keeps cinemas with a screening of that film still to come: in the mock, a showtime
      // of that title after now.
      const film = filmId === null ? null : MOCK_FILMS.find((f) => f.id === Number(filmId));
      const showing = (cinemaId: number) =>
        showtimesForCinema(cinemaId).some(
          (s) =>
            s.filmTitle === film?.title && new Date(s.startsAt).getTime() > Date.now(),
        );

      const rows = CINEMAS.map(toSummary);
      const body: Cinema[] = rows
        .filter((c) => country === null || c.country === country)
        .filter((c) => filmId === null || showing(c.id));

      return HttpResponse.json(body);
    }),

    // Title contains the text, prefix matches first, as the real query orders them. Mock films
    // are in both countries, so country changes nothing.
    http.get("/api/films/suggest", async ({ request }) => {
      await delay(LATENCY_MS);

      const text = (new URL(request.url).searchParams.get("q") ?? "").trim().toLowerCase();
      if (text.length < 2) return HttpResponse.json([] as FilmSuggestion[]);

      const body = MOCK_FILMS.filter((f) => f.title.toLowerCase().includes(text)).sort(
        (a, b) =>
          Number(b.title.toLowerCase().startsWith(text)) -
            Number(a.title.toLowerCase().startsWith(text)) ||
          a.title.localeCompare(b.title),
      );
      return HttpResponse.json(body);
    }),

    // Before the :cinemaId route, which is load-bearing. MSW matches handlers in array order, so
    // a parameter route first would read "nearest" as an id. Spring prefers literal segments, so
    // this is a router difference.
        // Before the :cinemaId route, same reason.
    http.get("/api/cinemas/nearest", async ({ request }) => {
      await delay(LATENCY_MS);

      const params = new URL(request.url).searchParams;
      const lat = Number(params.get("lat"));
      const lon = Number(params.get("lon"));
      const rawLimit = params.get("limit");

      // Absent and unparseable are both 400, as on the server. Number(null) is 0, which would
      // pass as a coordinate in the Gulf of Guinea, so the presence check stays.
      for (const name of ["lat", "lon"] as const) {
        const value = params.get(name);
        if (value === null) {
          return badRequest(
            "/api/cinemas/nearest",
            `Required request parameter '${name}' for method parameter type double is not present.`,
          );
        }
        if (!Number.isFinite(Number(value))) {
          return badRequest(
            "/api/cinemas/nearest",
            `Failed to convert value of type 'java.lang.String' to required type 'double'; nested exception is java.lang.NumberFormatException: For input string: "${value}"`,
          );
        }
      }

      // 422, not 400, for a number that parsed but is not a coordinate, matching
      // CinemaController: understood, but wrong.
      if (lat < -90 || lat > 90) {
        return invalid(
          "/api/cinemas/nearest",
          `lat must be between -90 and 90, got ${lat}.`,
        );
      }
      if (lon < -180 || lon > 180) {
        return invalid(
          "/api/cinemas/nearest",
          `lon must be between -180 and 180, got ${lon}.`,
        );
      }

      const requested = rawLimit === null ? NEAREST_DEFAULT : Number(rawLimit);
      if (!Number.isInteger(requested) || requested < 1) {
        return invalid(
          "/api/cinemas/nearest",
          `limit must be at least 1, got ${requested}.`,
        );
      }

      const body: NearestCinema[] = priceCinemas(
        nearest(lat, lon, Math.min(requested, NEAREST_MAX)),
        FROM_PRICE_WINDOW_HOURS,
      );
      return HttpResponse.json(body);
    }),
        // Also before :cinemaId. Validation is nearest's with metres for limit. Clamped, not
        // rejected, because asking for 500km is not a mistake. The fallback is priced too, since
        // the price is half the sentence the panel says.
    http.get("/api/cinemas/within", async ({ request }) => {
      await delay(LATENCY_MS);

      const params = new URL(request.url).searchParams;
      const lat = Number(params.get("lat"));
      const lon = Number(params.get("lon"));
      const rawMetres = params.get("metres");

      for (const name of ["lat", "lon"] as const) {
        const value = params.get(name);
        if (value === null) {
          return badRequest(
            "/api/cinemas/within",
            `Required request parameter '${name}' for method parameter type double is not present.`,
          );
        }
        if (!Number.isFinite(Number(value))) {
          return badRequest(
            "/api/cinemas/within",
            `Failed to convert value of type 'java.lang.String' to required type 'double'; nested exception is java.lang.NumberFormatException: For input string: "${value}"`,
          );
        }
      }

      if (lat < -90 || lat > 90) {
        return invalid(
          "/api/cinemas/within",
          `lat must be between -90 and 90, got ${lat}.`,
        );
      }
      if (lon < -180 || lon > 180) {
        return invalid(
          "/api/cinemas/within",
          `lon must be between -180 and 180, got ${lon}.`,
        );
      }

      const requested = rawMetres === null ? WITHIN_DEFAULT : Number(rawMetres);
      if (!Number.isInteger(requested) || requested < 1) {
        return invalid(
          "/api/cinemas/within",
          `metres must be at least 1, got ${requested}.`,
        );
      }

      const radiusMetres = Math.min(requested, WITHIN_MAX);
      const inside = priceCinemas(
        within(lat, lon, radiusMetres),
        FROM_PRICE_WINDOW_HOURS,
      );

      if (inside.length > 0) {
        const body: CinemasWithin = {
          radiusMetres,
          cinemas: inside,
          nearestOutside: null,
        };
        return HttpResponse.json(body);
      }

      const fallback = priceCinemas(
        nearest(lat, lon, 1),
        FROM_PRICE_WINDOW_HOURS,
      );
      const body: CinemasWithin = {
        radiusMetres,
        cinemas: [],
        nearestOutside: fallback[0] ?? null,
      };
      return HttpResponse.json(body);
    }),

    
    // Demo mode has no routing provider, so it answers as the server does with none configured,
    // and the legend shows its fallback.
    http.get("/api/cinemas/:cinemaId/route", async ({ params }) => {
      await delay(LATENCY_MS);
      return problemResponse(
        problem(
          "routing-unavailable",
          503,
          "Routing unavailable",
          "Routing is not configured.",
          `/api/cinemas/${params.cinemaId}/route`,
        ),
      );
    }),

        http.get("/api/cinemas/cities", async () => {
      await delay(LATENCY_MS);
      const body: CinemaCity[] = cities();
      return HttpResponse.json(body);
    }),

    http.get("/api/cinemas/:cinemaId", async ({ params }) => {
      await delay(LATENCY_MS);
      const cinemaId = Number(params.cinemaId);
      const cinema = Number.isInteger(cinemaId) ? cinemaById(cinemaId) : undefined;

      if (!cinema) {
        return notFound(
          `/api/cinemas/${params.cinemaId}`,
          `No cinema with id ${params.cinemaId}.`,
        );
      }

      const body: CinemaDetail = toDetail(cinema);
      return HttpResponse.json(body);
    }),
    
    http.get("/api/showtimes", async ({ request }) => {
      await delay(LATENCY_MS);

      const raw = new URL(request.url).searchParams.get("cinemaId");

      // The three answers the server distinguishes, in its order: no parameter is a 400, an
      // unknown cinema a 404, a real cinema with nothing scheduled an empty list. Collapsing any
      // two would make the client guess.
      if (raw === null) {
        return badRequest(
          "/api/showtimes",
          "Required request parameter 'cinemaId' for method parameter type long is not present.",
        );
      }

      const cinemaId = Number(raw);
      if (!Number.isInteger(cinemaId)) {
        return badRequest(
          "/api/showtimes",
          `Failed to convert value of type 'java.lang.String' to required type 'long'; nested exception is java.lang.NumberFormatException: For input string: "${raw}"`,
        );
      }

      const cinema = cinemaById(cinemaId);
      if (!cinema) {
        return notFound("/api/showtimes", `No cinema with id ${cinemaId}.`);
      }

      // Optional, like the real parameter. A value that is not a date is a 400 from Spring before
      // any controller runs.
      const date = new URL(request.url).searchParams.get("date");
      if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return badRequest(
          "/api/showtimes",
          `Failed to convert value of type 'java.lang.String' to required type 'java.time.LocalDate'; Parse attempt failed for value [${date}]`,
        );
      }

      // Upcoming only, soonest first. With a date, that calendar day by the cinema's own clock,
      // uncapped; without one, the soonest twelve.
      const now = Date.now();
      const upcoming = showtimesForCinema(cinemaId)
        .filter((showtime) => new Date(showtime.startsAt).getTime() > now)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const chosen =
        date === null
          ? upcoming.slice(0, 12)
          : upcoming.filter(
              (showtime) => dateAt(showtime.startsAt, cinema.timezone) === date,
            );

      const body: Showtime[] = chosen.map((showtime) => ({
        ...showtime,
        ...fromPriceFor(showtime.id),
        seatsAvailable: seatsAvailableFor(showtime.id),
      }));
      return HttpResponse.json(body);
    }),

    // Registered before /:showtimeId, or "days" would be read as an id.
    http.get("/api/showtimes/days", async ({ request }) => {
      await delay(LATENCY_MS);

      const raw = new URL(request.url).searchParams.get("cinemaId");
      if (raw === null) {
        return badRequest(
          "/api/showtimes/days",
          "Required request parameter 'cinemaId' for method parameter type long is not present.",
        );
      }

      const cinemaId = Number(raw);
      const cinema = Number.isInteger(cinemaId) ? cinemaById(cinemaId) : undefined;
      if (!cinema) {
        return notFound("/api/showtimes/days", `No cinema with id ${raw}.`);
      }

      const now = Date.now();
      const counts = new Map<string, number>();
      for (const showtime of showtimesForCinema(cinemaId)) {
        if (new Date(showtime.startsAt).getTime() <= now) continue;
        const day = dateAt(showtime.startsAt, cinema.timezone);
        counts.set(day, (counts.get(day) ?? 0) + 1);
      }

      const body: ShowtimeDay[] = [...counts.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, showtimes]) => ({ date, showtimes }));
      return HttpResponse.json(body);
    }),

    http.get("/api/showtimes/:showtimeId", async ({ params }) => {
      await delay(LATENCY_MS);
      const showtimeId = Number(params.showtimeId);
      const showtime = Number.isInteger(showtimeId) ? findShowtime(showtimeId) : undefined;

      if (!showtime) {
        return notFound(
          `/api/showtimes/${params.showtimeId}`,
          `No showtime with id ${params.showtimeId}.`,
        );
      }

      // No starts_at filter, as on the server: a screening stays readable after it starts, so a
      // bookmarked page still renders.
      const body: Showtime = {
        ...showtime,
        ...fromPriceFor(showtime.id),
        seatsAvailable: seatsAvailableFor(showtime.id),
      };
      return HttpResponse.json(body);
    }),
   
     http.get("/api/showtimes/:showtimeId/seats", async ({ params }) => {
       await delay(LATENCY_MS);
       const showtimeId = Number(params.showtimeId);
   
       if (!Number.isInteger(showtimeId) || !findShowtime(showtimeId)) {
         return notFound(
           `/api/showtimes/${params.showtimeId}/seats`,
           `No showtime with id ${params.showtimeId}.`,
         );
       }
   
       const body: SeatMap = {
        showtimeId,
        seats: seatMapFor(showtimeId),
        aisleAfter: AISLE_AFTER,
        priceRules: priceRatesFor(showtimeId),
      };
       return HttpResponse.json(body);
     }),
   
     http.post("/api/holds", async ({ request }) => {
       await delay(LATENCY_MS);
   
       let payload: { showtimeId?: unknown; seatIds?: unknown };
       try {
         payload = (await request.json()) as typeof payload;
       } catch {
         payload = {};
       }
   
       const { showtimeId, seatIds } = payload;
   
       if (typeof showtimeId !== "number") {
         return invalid("/api/holds", "showtimeId is required and must be a number.");
       }
       if (!Array.isArray(seatIds) || seatIds.some((id) => typeof id !== "number")) {
         return invalid("/api/holds", "seatIds is required and must be an array of numbers.");
       }
       if (seatIds.length < 1 || seatIds.length > MAX_SEATS_MEMBER) {
         return invalid(
           "/api/holds",
           `seatIds must contain between 1 and ${MAX_SEATS_MEMBER} seats.`,
         );
       }
       // Rejected, not deduped: a repeated seat is a client bug, and deduping makes the requested
       // count ambiguous.
       if (new Set(seatIds).size !== seatIds.length) {
         return invalid("/api/holds", "seatIds must not repeat a seat.");
       }
   
       
   
       const outcome = createHold(showtimeId, seatIds as number[]);
   
       if (!outcome.ok) {
         if (outcome.reason === "unavailable") {
           return problemResponse(
             problem(
               "seats-unavailable",
               409,
               "Seats unavailable",
               unavailableDetail(seatIds.length, outcome.unavailable),
               "/api/holds",
               { unavailableSeats: outcome.unavailable },
             ),
           );
         }
         return notFound(
           "/api/holds",
           outcome.reason === "no-such-showtime"
             ? `No showtime with id ${showtimeId}.`
             : `No seat with id ${outcome.seatId}.`,
         );
       }
   
       const showtime = findShowtime(showtimeId)!;
           const seats = heldSeats(outcome.seats, outcome.hold);
   
       const body: Hold = {
         holdId: outcome.hold.holdId,
         showtimeId: outcome.hold.showtimeId,
         seats,
         totalMinor: totalOf(seats),
         currency: showtime.currency,
                 // Zero bands are kept on the hold, as the server keeps them, and filtered out of
                 // the response. One group per tier.
        pricingGroups: pricingGroupsOf(outcome.hold, outcome.seats),
         expiresAt: new Date(outcome.hold.expiresAt).toISOString(),
         ttlSeconds: HOLD_TTL_SECONDS,
       };
   
       return HttpResponse.json(body, {
         status: 201,
         headers: { Location: `/api/holds/${outcome.hold.holdId}` },
       });
     }),
   
     http.get("/api/holds/:holdId", async ({ params }) => {
       await delay(LATENCY_MS);
       const holdId = String(params.holdId);
       const hold = getHoldRecord(holdId);
       const showtime = hold ? findShowtime(hold.showtimeId) : undefined;
   
       if (!hold || !showtime) {
         return notFound(`/api/holds/${holdId}`, `No hold with id ${holdId}.`);
       }
   
       const status: HoldStatus =
         hold.convertedAt !== null
           ? "CONVERTED"
           : hold.expiresAt > Date.now()
             ? "ACTIVE"
             : "EXPIRED";
   
           const positions = seatsInOrder(hold.seatIds);
    const seats = heldSeats(positions, hold);
   
       const body: HoldDetail = {
         holdId: hold.holdId,
         showtimeId: hold.showtimeId,
         seats,
         totalMinor: totalOf(seats),
         currency: showtime.currency,
                // Read back unchanged, so a checkout reloaded four minutes in shows the same
                // figures as the quote.
        pricingGroups: pricingGroupsOf(hold, positions),
         expiresAt: new Date(hold.expiresAt).toISOString(),
         ttlSeconds: remainingSeconds(hold.expiresAt),
         status,
       };
       return HttpResponse.json(body);
     }),
   
     http.delete("/api/holds/:holdId", async ({ params }) => {
       await delay(LATENCY_MS);
       const holdId = String(params.holdId);
       const outcome = releaseHold(holdId);
   
       if (!outcome.ok) {
         if (outcome.reason === "already-converted") {
           return problemResponse(
             problem(
               "hold-already-converted",
               409,
               "Hold already converted",
               "That hold is already a booking and cannot be released.",
               `/api/holds/${holdId}`,
             ),
           );
         }
         return notFound(`/api/holds/${holdId}`, `No hold with id ${holdId}.`);
       }
       return new HttpResponse(null, { status: 204 });
     }),
   
     http.post("/api/bookings", async ({ request }) => {
       await delay(LATENCY_MS);
   
       let payload: { holdId?: unknown };
       try {
         payload = (await request.json()) as typeof payload;
       } catch {
         payload = {};
       }
   
       if (typeof payload.holdId !== "string" || payload.holdId.length === 0) {
         return invalid("/api/bookings", "holdId is required.");
       }
   
       const holdId = payload.holdId;
       const key = request.headers.get("Idempotency-Key");
   
       // The hash is over the one meaningful field, as in the service.
       if (key) {
         const seen = findIdempotency(key);
         if (seen) {
           if (seen.requestHash !== holdId) {
             return problemResponse(
               problem(
                 "idempotency-key-reused",
                 422,
                 "Idempotency key reused",
                 "That Idempotency-Key was already used for a different request. Use a new key.",
                 "/api/bookings",
               ),
             );
           }
           // Replay. Re-read rather than store a body, since a booking never changes.
           const existing = getBooking(seen.reference);
           if (existing) return HttpResponse.json(existing, { status: 201 });
         }
       }
   
       const outcome = createBooking(holdId);
   
       if (!outcome.ok) {
         switch (outcome.reason) {
           case "expired":
             return problemResponse(
               problem(
                 "hold-expired",
                 409,
                 "Hold expired",
                 "That hold expired before it was confirmed. The seats are available again.",
                 "/api/bookings",
               ),
             );
           case "already-converted":
             return problemResponse(
               problem(
                 "hold-already-converted",
                 409,
                 "Hold already converted",
                 "That hold has already been converted into a booking.",
                 "/api/bookings",
               ),
             );
           default:
             return notFound("/api/bookings", `No hold with id ${holdId}.`);
         }
       }
   
       if (key) {
         rememberIdempotency(key, holdId, outcome.booking.bookingReference);
       }
   
       return HttpResponse.json(outcome.booking, { status: 201 });
     }),
   
     http.get("/api/bookings/:reference", async ({ params }) => {
       await delay(LATENCY_MS);
       const reference = String(params.reference);
       const booking = getBooking(reference);
   
       if (!booking) {
         return notFound(
           `/api/bookings/${reference}`,
           `No booking with reference ${reference}.`,
         );
       }
       return HttpResponse.json(booking);
     }),
   ];
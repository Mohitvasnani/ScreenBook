// The only place that calls fetch. Everything else goes through api.*, which makes the mock-to-
// live switch a single env var.

   import { API_BASE_URL } from "./apiConfig";
   import { ApiError, type ProblemDetail } from "./problemDetails";
   import type {
     Booking,
     ForgotPasswordRequest,
     Hold,
     HoldDetail,
     LoginRequest,
     ResetPasswordRequest,
     SeatMap,
     Showtime,
    ShowtimeDay,
    FilmSuggestion,
     SignupRequest,
     User,
     Cinema,
     CinemaDetail,
     NearestCinema,
     CinemasWithin,
     CinemaRoute,
     CinemaCity,

   } from "@/types/api";
   
   // Spring's CookieCsrfTokenRepository writes this cookie readable on purpose: a CSRF token is
   // secret from other origins, not from the page.
   const CSRF_COOKIE = "XSRF-TOKEN";
   const CSRF_HEADER = "X-XSRF-TOKEN";
   
   function csrfToken(): string | null {
     // No document during server render.
     if (typeof document === "undefined") return null;
   
     const entry = document.cookie
       .split("; ")
       .find((pair) => pair.startsWith(`${CSRF_COOKIE}=`));
   
     return entry ? decodeURIComponent(entry.slice(CSRF_COOKIE.length + 1)) : null;
   }
   
   // Safe methods are exempt from CSRF on the server, so a GET needs no header.
   function needsCsrf(method: string): boolean {
     return !["GET", "HEAD", "OPTIONS", "TRACE"].includes(method.toUpperCase());
   }
   
   // One refresh at a time in this tab. Refresh tokens rotate and a replayed one revokes every
   // session, so a second 401 must wait on the first refresh. Module scope, since a refresh is
   // not a rendering concern.
   let inFlightRefresh: Promise<boolean> | null = null;
   
   // The promise above covers one tab. Two tabs share one cookie jar and would present the same
   // refresh cookie, so Web Locks serialises them. Without the API it runs unserialised, since
   // losing the lock costs a session but refusing to run costs the app.
   async function withCrossTabLock<T>(run: () => Promise<T>): Promise<T> {
     if (typeof navigator === "undefined" || !("locks" in navigator)) return run();
   
     // request() is generic over the callback's return type, so an async callback reads as
     // Promise<Promise<T>>. Awaiting here makes the type match what happens.
     return await navigator.locks.request("screenbook-refresh", run);
   }
   
   function refreshSession(): Promise<boolean> {
     if (inFlightRefresh) return inFlightRefresh;
   
     inFlightRefresh = withCrossTabLock(() =>
       send<User>("/auth/refresh", { method: "POST" })
         .then(() => true)
         .catch(() => false),
     ).finally(() => {
       // Cleared either way, so the next 401 starts a fresh attempt.
       inFlightRefresh = null;
     });
   
     return inFlightRefresh;
   }
   
   // One fetch, no retry. The layer that handles 401s is below.
   async function send<T>(path: string, init: RequestInit = {}): Promise<T> {
     const method = init.method ?? "GET";
     const csrf = needsCsrf(method) ? csrfToken() : null;
   
     const response = await fetch(`${API_BASE_URL}/api${path}`, {
       ...init,
       // Already the default for same-origin, stated because the session design depends on it:
       // the Next.js rewrite is what makes the cookie first-party.
       credentials: "same-origin",
       headers: {
         Accept: "application/json",
         ...(init.body ? { "Content-Type": "application/json" } : {}),
         ...(csrf ? { [CSRF_HEADER]: csrf } : {}),
         ...init.headers,
       },
     });
   
     if (!response.ok) {
       // The API sends problem details. A proxy, CDN or platform error page does not, so anything
       // not recognisably RFC 9457 is replaced with the same shape. The check is on the parsed
       // body, since a Vercel 404 is valid JSON with no type field.
       const fallback: ProblemDetail = {
         type: "about:blank",
         title: response.statusText || "Request failed",
         status: response.status,
       };
   
       let detail = fallback;
       try {
         const body: unknown = await response.json();
         if (
           typeof body === "object" &&
           body !== null &&
           typeof (body as ProblemDetail).type === "string"
         ) {
           detail = body as ProblemDetail;
         }
       } catch {
         // Not JSON, usually an HTML error page. fallback already says what is knowable.
       }
       throw new ApiError(detail);
     }
   
     // 204 and 202 are success with nothing to say. Checked on the status, because parsing and
     // catching would also swallow a malformed body.
     if (response.status === 204 || response.status === 202) return undefined as T;
   
     return (await response.json()) as T;
   }
   
   async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
     try {
       return await send<T>(path, init);
     } catch (error) {
       if (!(error instanceof ApiError) || error.status !== 401) throw error;
   
       // The auth endpoints own their 401s. A wrong password is not an expired session, and
       // refreshing would loop.
       if (path.startsWith("/auth/")) throw error;
   
       if (!(await refreshSession())) throw error;
   
       // Once only. If this also 401s the session is gone. init.body is a string, so replaying is
       // safe, and a booking retry reuses its Idempotency-Key, which is what that header is for.
       return await send<T>(path, init);
     }
   }
   
   export const api = {
    // Cheapest public GET: under two characters the server returns an empty list without touching
    // the database. Used only by WakeNotice to tell a sleeping free-tier API from a live one. The
    // timeout is per attempt, so a request the proxy leaves hanging does not hang the notice too.
    wake: () =>
      send<unknown>("/films/suggest?q=", { signal: AbortSignal.timeout(20_000) }),

    // country is optional and the server filters on it, so a client can load one country's
    // cinemas instead of all of them.
    listCinemas: (country?: string, filmId?: number) => {
      const params = new URLSearchParams();
      if (country !== undefined) params.set("country", country);
      if (filmId !== undefined) params.set("filmId", String(filmId));
      const query = params.toString();
      return request<Cinema[]>(query === "" ? "/cinemas" : `/cinemas?${query}`);
    },

    // Films whose title contains the text. country narrows to films released there. The server
    // returns an empty list for text under two characters.
    suggestFilms: (text: string, country?: string) =>
      request<FilmSuggestion[]>(
        `/films/suggest?${new URLSearchParams({
          q: text,
          ...(country === undefined ? {} : { country }),
        })}`,
      ),

    // URLSearchParams, so coordinates need no hand escaping. limit is omitted when absent, since
    // the server reads an absent parameter as the default and an unparseable one as a 400.
    nearestCinemas: (lat: number, lon: number, limit?: number) =>
      request<NearestCinema[]>(
        `/cinemas/nearest?${new URLSearchParams({
          lat: String(lat),
          lon: String(lon),
          ...(limit === undefined ? {} : { limit: String(limit) }),
        })}`,
      ),
          // The radius search. metres is omitted when absent for the same reason. Returns an
          // object because an empty radius still has something to say: the nearest cinema outside
          // it.
    cinemasWithin: (lat: number, lon: number, metres?: number) =>
      request<CinemasWithin>(
        `/cinemas/within?${new URLSearchParams({
          lat: String(lat),
          lon: String(lon),
          ...(metres === undefined ? {} : { metres: String(metres) }),
        })}`,
      ),

      
    // Road geometry for one cinema. Called on a click only, since the provider's free tier is
    // small.
    cinemaRoute: (cinemaId: number, lat: number, lon: number) =>
      request<CinemaRoute>(
        `/cinemas/${cinemaId}/route?${new URLSearchParams({
          lat: String(lat),
          lon: String(lon),
        })}`,
      ),

    // One row per city: 40 rows against 976, so this is the cheap call.
    cinemaCities: () => request<CinemaCity[]>("/cinemas/cities"),

    getCinema: (cinemaId: number) => request<CinemaDetail>(`/cinemas/${cinemaId}`),

    // cinemaId is required, as on the server, so a call without one is a type error, not a
    // runtime 400.
    // date is optional. Without it: the soonest few. With YYYY-MM-DD: that calendar day by the
    // cinema's own clock.
    listShowtimes: (cinemaId: number, date?: string) =>
      request<Showtime[]>(
        date === undefined
          ? `/showtimes?cinemaId=${cinemaId}`
          : `/showtimes?${new URLSearchParams({ cinemaId: String(cinemaId), date })}`,
      ),

    // Which days at this cinema have anything on, for the date strip.
    showtimeDays: (cinemaId: number) =>
      request<ShowtimeDay[]>(`/showtimes/days?cinemaId=${cinemaId}`),
  
      // One screening. A page reached by showtime id alone has no cinema to scope a list with, so
      // it fetches the screening directly.
      getShowtime: (showtimeId: number) =>
        request<Showtime>(`/showtimes/${showtimeId}`),
  
      getSeatMap: (showtimeId: number) =>
        request<SeatMap>(`/showtimes/${showtimeId}/seats`),
  
      createHold: (showtimeId: number, seatIds: number[]) =>
        request<Hold>("/holds", {
          method: "POST",
          body: JSON.stringify({ showtimeId, seatIds }),
        }),
  
      getHold: (holdId: string) => request<HoldDetail>(`/holds/${holdId}`),
   
     // Hand a seat back before the hold lapses, instead of leaving it locked.
     releaseHold: (holdId: string) =>
       request<void>(`/holds/${holdId}`, { method: "DELETE" }),
   
     // The key makes this safe to retry: the same key returns the original booking, not a 409.
     // email is for guests; undefined drops out of JSON.stringify, so no field is sent.
     createBooking: (holdId: string, idempotencyKey?: string, email?: string) =>
       request<Booking>("/bookings", {
         method: "POST",
         body: JSON.stringify({ holdId, email }),
         headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
       }),
   
     getBooking: (reference: string) => request<Booking>(`/bookings/${reference}`),
   
     // Signing up signs you in. The session arrives as cookies the page cannot read.
     signUp: (body: SignupRequest) =>
       request<User>("/auth/signup", {
         method: "POST",
         body: JSON.stringify(body),
       }),
   
     logIn: (body: LoginRequest) =>
       request<User>("/auth/login", {
         method: "POST",
         body: JSON.stringify(body),
       }),
   
     // 204. Calling it without a session is not an error.
     logOut: () => request<void>("/auth/logout", { method: "POST" }),
   
     // 202 whatever happened, on purpose: an unknown, rate-limited or real address look the same.
     // Nothing in the UI may imply otherwise.
     forgotPassword: (body: ForgotPasswordRequest) =>
       request<void>("/auth/forgot-password", {
         method: "POST",
         body: JSON.stringify(body),
       }),
   
     // 204, and it clears the session cookies too, since the reset revoked every session.
     resetPassword: (body: ResetPasswordRequest) =>
       request<void>("/auth/reset-password", {
         method: "POST",
         body: JSON.stringify(body),
       }),
   
     // Who the cookie says you are. For a guest this 401s, tries one refresh that also 401s, then
     // throws: two requests to learn there is no session. That is the cost of an httpOnly refresh
     // cookie. A readable hint cookie could fix it later.
     me: () => request<User>("/me"),
   
          myUpcomingBookings: () => request<Booking[]>("/me/bookings/upcoming"),
     myPastBookings: () => request<Booking[]>("/me/bookings/past"),
   };
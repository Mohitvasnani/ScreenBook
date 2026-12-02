// Shapes defined by docs/api-contract.md, written by hand so drift between client and server
// shows up as a type error.

   export type SeatStatus = "AVAILABLE" | "HELD" | "BOOKED";
   export type HoldStatus = "ACTIVE" | "EXPIRED" | "CONVERTED";
   
   // One row of GET /api/showtimes/days: a calendar day at one cinema, on its own calendar, with
   // the screenings it still has. date is YYYY-MM-DD and goes straight back into listShowtimes.
   // Empty days are not sent.
// One row of GET /api/films/suggest. overview is display only: nothing searches on it.
export interface FilmSuggestion {
  id: number;
  title: string;
  posterPath: string | null;
  overview: string | null;
  runtimeMinutes: number;
}

export interface ShowtimeDay {
  date: string;
  showtimes: number;
}

export interface Showtime {
    id: number;
        // The cinema this screening is at, so a page reached by showtime id alone can name the
        // building and format the time in its zone.
    cinemaId: number;
    filmTitle: string;
    posterPath: string | null;
    screenName: string;
    startsAt: string;
    runtimeMinutes: number;
    // The cheapest seat's listed price before any rule, in integer minor units.
    basePriceMinor: number;
    // The cheapest seat actually on sale, after the rules. Show this as the from price, since a
    // headline price nobody can buy at is misleading.
    priceMinor: number;
    currency: string;
    seatsAvailable: number;
    seatsTotal: number;
  }

     // A cinema, as GET /api/cinemas returns it. MapLibre takes the coordinates as [lon, lat],
     // the opposite order to how they are named here.
      export interface Cinema {
        id: number;
        name: string;
        city: string;
        state: string;
                // GB or IN: where the building is, not what it charges in, though the two agree
                // today.
        country: "GB" | "IN";
        latitude: number;
        longitude: number;
        // ISO 4217, and the cinema's, not the customer's. Nothing converts currencies, so an
        // amount only means something next to its code.
        currency: string;
        screenCount: number;
      }
    
      // GET /api/cinemas/nearest. The cinema fields plus a distance. The server repeats the
      // fields only because a Java record cannot extend another.
            // GET /api/cinemas/nearest, and the rows inside GET /api/cinemas/within. The cinema
            // fields plus a distance.
      export interface NearestCinema extends Cinema {
        // Whole metres, rounded server-side. Sub-metre precision is noise.
        distanceMetres: number;
        // The cheapest seat on sale inside the server's from-price window, after the rules and in
        // this row's currency. Null only means no screening in that window.
        fromPriceMinor: number | null;
      }

            // GET /api/cinemas/within. An object, not an array, because there are two things to
            // say. radiusMetres is what the server used after clamping, so a drawn circle matches
            // the rows. nearestOutside is set only when cinemas is empty, so the panel can say
            // how far the closest one is.
      export interface CinemasWithin {
        radiusMetres: number;
        cinemas: NearestCinema[];
        nearestOutside: NearestCinema | null;
      }

      
// GET /api/cinemas/{cinemaId}/route. coordinates is longitude first, as MapLibre wants. A 503
// means no road route right now, and the straight line stays.
export interface CinemaRoute {
  distanceMetres: number;
  durationSeconds: number;
  coordinates: [number, number][];
}

      // GET /api/cinemas/cities: one pin per city, not per cinema. Coordinates are the mean of
      // that city's cinemas, computed on the server. No currency or screen count, since those
      // belong to cinemas.
      export interface CinemaCity {
        country: "GB" | "IN";
        state: string;
        city: string;
        cinemaCount: number;
        latitude: number;
        longitude: number;
      }
      // GET /api/cinemas/{cinemaId}.
      export interface CinemaDetail extends Cinema {
        address: string;
        // An IANA zone name, so a screening prints in its own cinema's local time. startsAt is an
        // instant, so the client cannot work the zone out itself.
        timezone: string;
      }
   
   export type Tier = "NORMAL" | "PREMIUM" | "EXECUTIVE";
   
   export interface Seat {
    id: number;
    rowLabel: string;
    seatNumber: number;
    status: SeatStatus;
    tier: Tier;
    // Display label for the tier, from the server so the code-to-text mapping lives in one place.
    tierName: string;
    // The listed price for this hall class and tier, before any rule.
    basePriceMinor: number;
    // What it costs now, after the rules. Equals basePriceMinor when no rule fires. Not frozen: a
    // price is only promised once a hold exists.
    priceMinor: number;
    currency: string;
  }
  
  export interface SeatMap {
    showtimeId: number;
    seats: Seat[];
       
    // Seat numbers after which the room has a gangway, from screen.aisle_after. The client
    // derives the blocks. Empty means a small screen with no aisle, not a missing value.
    aisleAfter: number[];
    priceRules: PriceRate[];
  }
  
  export interface PriceRate {
    code: PriceRuleCode;
    label: string;
    basisPoints: number;
  }
   
   export interface HeldSeat {
    seatId: number;
    rowLabel: string;
    seatNumber: number;
    tier: Tier;
    // Integer minor units, frozen at claim time. This is what will be charged.
    priceMinor: number;
  }
  
 export type PriceRuleCode =
  | "OCCUPANCY"
  | "LEAD_TIME"
  | "TIME_OF_DAY"
  | "DAY_OF_WEEK"
  | "WEEKS_SINCE_RELEASE"
  | "CAP";

export interface PriceLine {
  code: PriceRuleCode;
  // Resolved copy from the server, snapshotted when the hold was taken, so an old booking keeps
  // the wording it was shown.
  label: string;
  // Integer basis points: 2000 is 20 percent.
  basisPoints: number;
  // What that percentage came to, in minor units. Signed: the cap is negative.
  adjustmentMinor: number;
}

export interface Pricing {
  // The listed price for this hall class and tier, before any rule.
  baseMinor: number;
  // What one seat actually costs.
  adjustedMinor: number;

  
  // Only the rules that moved the price. Empty means the listed price stands, which the UI shows
  // as one line.
  rules: PriceLine[];
}

// One tier on a hold, priced on its own. A hold across two tiers has two bases: the same basis
// points, different money. baseMinor plus every adjustmentMinor equals adjustedMinor.
export interface PricingGroup extends Pricing {
  tier: Tier;
  // How many of the hold's seats are in this tier.
  seatCount: number;
}

  export interface Hold {
  holdId: string;
  showtimeId: number;
  seats: HeldSeat[];
  totalMinor: number;
  currency: string;
  // One group per tier on the hold, cheapest first. A hold can span tiers, so there is no single
  // breakdown.
  pricingGroups: PricingGroup[];
  expiresAt: string;
  ttlSeconds: number;
}
   
   export interface HoldDetail extends Hold {
     status: HoldStatus;
   }
   
   export interface BookedSeat {
     rowLabel: string;
     seatNumber: number;
     tier: Tier;
     // What was actually charged for this seat, so a later price change never rewrites a receipt.
     pricePaidMinor: number;
   }
   
   export interface Booking {
     // Short code to be read aloud, not the primary key.
     bookingReference: string;
     showtimeId: number;
     filmTitle: string;
     screenName: string;
     startsAt: string;
     seats: BookedSeat[];
     totalPaidMinor: number;
     currency: string;
     bookedAt: string;
   }
   
   export interface CreateHoldRequest {
     showtimeId: number;
     // Capped per guest or member (see the contract), with no repeats. A repeated seat is
     // rejected, not deduped.
     seatIds: number[];
   }
   
   export interface CreateBookingRequest {
     // The hold already knows its seats and showtime, so sending them again could disagree with
     // the server.
     holdId: string;
     // For guests, who have no account: how a confirmation reaches them. Never used to decide who
     // owns a booking, which comes from the session cookie.
     email?: string;
   }
   
   // One seat that could not be claimed, from the seats-unavailable 409's unavailableSeats. Only
   // the lost seats are listed, so requested minus these is the retry payload.
   export interface UnavailableSeat {
     seatId: number;
     rowLabel: string;
     seatNumber: number;
     status: SeatStatus;
   }
   
   // The signed-in account, as /api/me and the auth endpoints return it. No token: the session is
   // in cookies the page cannot read.
   export interface User {
     id: string;
     email: string;
     displayName: string;
     createdAt: string;
   }
   
   export interface SignupRequest {
     email: string;
     // 8 to 72 characters. BCrypt ignores everything past 72 bytes, so a longer password would
     // have a silent dead tail.
     password: string;
     displayName: string;
   }
   
   export interface LoginRequest {
     email: string;
     password: string;
   }

   export interface ForgotPasswordRequest {
    email: string;
  }
  
  export interface ResetPasswordRequest {
    // From the emailed link. The token names the account, so no address is sent: trusting one
    // would let any valid token reset anybody.
    token: string;
    // 8 to 72 characters, same as signup.
    password: string;
  }

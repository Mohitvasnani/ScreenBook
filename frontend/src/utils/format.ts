/* Money is stored and sent as integer minor units. It becomes a decimal string
   here and nowhere else.

   Fraction digits are all or nothing. A whole number of rupees prints as 350,
   and anything else prints both digits as 367.50. Never one digit: a 5% band
   on a 350 listing is 17.50, so the half rupee is real and has to show, but
   "367.5" is not a way anybody writes money. The amount decides, which is why
   minimumFractionDigits is computed rather than fixed. */
   export function money(minor: number, currency: string): string {
    const wholeUnits = minor % 100 === 0;
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency,
      minimumFractionDigits: wholeUnits ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(minor / 100);
  }
  
  export function clockTime(iso: string): string {
    return new Date(iso).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  
  export function dayAndTime(iso: string): string {
    const day = new Date(iso).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
    return `${day}, ${clockTime(iso)}`;
  }
  
  export function runtime(minutes: number): string {
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
  }
  
  export function mmss(totalSeconds: number): string {
    const s = Math.max(0, totalSeconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  
  export const seatLabel = (rowLabel: string, seatNumber: number): string =>
    `${rowLabel}${seatNumber}`;
  
  /* "A2" or "A2, A3, F1". Used wherever a hold or booking names its seats. */
  export const seatNames = (
    seats: { rowLabel: string; seatNumber: number }[],
  ): string => seats.map((s) => seatLabel(s.rowLabel, s.seatNumber)).join(", ");

    /* The cinema's clock, not the browser's.

     clockTime and dayAndTime above read the viewer's zone, which was right when
     every screening was in one building. A 20:00 Jaipur screening is 20:00 to
     the people in the room, and startsAt is an instant, so without the cinema's
     zone a Liverpool viewer reads it as 14:30 and the evening pricing band makes
     no sense next to it. */
     export function clockTimeAt(iso: string, timeZone: string): string {
      return new Date(iso).toLocaleTimeString("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
    }
  
    export function dayAt(iso: string, timeZone: string): string {
      return new Date(iso).toLocaleDateString("en-GB", {
        timeZone,
        weekday: "long",
        day: "numeric",
        month: "long",
      });
    }
  
    /* Metres into something a person reads, in the units of the country the cinema
   is in: miles in the UK, kilometres in India. Short distances are metres in
   both, rounded to the nearest 50, because a cinema is not located to the
   metre and "718 m" claims a precision the coordinate does not have. */
export function distance(metres: number, country: "GB" | "IN"): string {
  /* About a tenth of a mile in the UK, a kilometre in India. */
  const metresBelow = country === "GB" ? 160 : 1000;
  if (metres < metresBelow) return `${Math.round(metres / 50) * 50} m`;

  if (country === "GB") return `${(metres / 1609.344).toFixed(1)} mi`;
  return `${(metres / 1000).toFixed(1)} km`;
}


/* A moment as a calendar date in a zone, "YYYY-MM-DD". en-CA because it is the
   one locale that prints the date in that order, so it compares and sorts as a
   string and matches what the date parameter on GET /api/showtimes takes. */
export function dateAt(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone });
}

/* A "YYYY-MM-DD" date as words. A date with no time and no zone has no instant,
   so it is read as noon UTC and printed in UTC: noon is far enough from either
   edge that no zone can push it onto a neighbouring day. */
export function dayWords(
  date: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    ...options,
    timeZone: "UTC",
  });
}

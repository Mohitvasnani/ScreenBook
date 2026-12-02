// Money is integer minor units and becomes a decimal string here only. Fraction digits are all or
// nothing: 350, or 367.50, never 367.5. A 5% band on 350 is 17.50, so the half rupee is real. The
// amount decides, so minimumFractionDigits is computed.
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
  
  // "A2" or "A2, A3, F1", used wherever a hold or booking names its seats.
  export const seatNames = (
    seats: { rowLabel: string; seatNumber: number }[],
  ): string => seats.map((s) => seatLabel(s.rowLabel, s.seatNumber)).join(", ");

    // The cinema's clock, not the browser's. clockTime and dayAndTime above use the viewer's
    // zone. startsAt is an instant, so without the cinema's zone a Liverpool viewer reads a 20:00
    // Jaipur show as 14:30.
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
  
    // Metres in the units of the cinema's country: miles in the UK, kilometres in India. Short
    // distances are rounded to 50 m, because a cinema is not located to the metre.
export function distance(metres: number, country: "GB" | "IN"): string {
  // About a tenth of a mile in the UK, a kilometre in India.
  const metresBelow = country === "GB" ? 160 : 1000;
  if (metres < metresBelow) return `${Math.round(metres / 50) * 50} m`;

  if (country === "GB") return `${(metres / 1609.344).toFixed(1)} mi`;
  return `${(metres / 1000).toFixed(1)} km`;
}

// A moment as YYYY-MM-DD in a zone. en-CA is the one locale that prints in that order, so it
// sorts as a string and matches the date parameter of GET /api/showtimes.
export function dateAt(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone });
}

// A YYYY-MM-DD date as words. A date has no instant, so read it as noon UTC and print in UTC:
// noon is far enough from either edge that no zone shifts the day.
export function dayWords(
  date: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    ...options,
    timeZone: "UTC",
  });
}

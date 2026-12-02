// Timezone arithmetic for demo mode. The real service leaves this to Postgres (AT TIME ZONE on
// cinema.timezone); this is the same three steps in JavaScript, and an approximation.

// A zone's offset from UTC at an instant, in milliseconds. Intl only reveals zone rules by
// formatting, so format the instant in the zone, read the wall clock back as if it were UTC, and
// the difference is the offset. hourCycle h23, because hour12 false prints midnight as 24 in some
// engines.
   function offsetMs(timeZone: string, at: Date): number {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .filter((part) => part.type !== "literal");
  
    const field = (type: string) =>
      Number(parts.find((part) => part.type === type)?.value ?? 0);
  
    const asIfUtc = Date.UTC(
      field("year"),
      field("month") - 1,
      field("day"),
      field("hour"),
      field("minute"),
      field("second"),
    );
  
    return asIfUtc - at.getTime();
  }
  
  // A wall-clock reading at a cinema, as a real instant: today's date in its zone plus dayOffset,
  // at the given local time, in the order of V13's SQL. The offset is read once, so a screening
  // across a daylight saving change is an hour out. Accepted here, and why the real seeder uses
  // Postgres.
  export function localInstant(
    timeZone: string,
    dayOffset: number,
    hour: number,
    minute: number,
  ): Date {
    const now = new Date();
    const offset = offsetMs(timeZone, now);
  
    // Shifted into the zone's wall clock and handled with the UTC setters, so the browser's own
    // zone never enters.
    const wall = new Date(now.getTime() + offset);
    wall.setUTCDate(wall.getUTCDate() + dayOffset);
    wall.setUTCHours(hour, minute, 0, 0);
  
    return new Date(wall.getTime() - offset);
  }
  
  // The hour and weekday an instant falls on at a cinema. 0 is Sunday, matching Date.getUTCDay,
  // so pricing.ts keeps its day numbers.
  export function localHourAndDay(
    instant: Date,
    timeZone: string,
  ): { hour: number; day: number } {
    const shifted = new Date(instant.getTime() + offsetMs(timeZone, instant));
    return { hour: shifted.getUTCHours(), day: shifted.getUTCDay() };

  }
    // The calendar date an instant falls on at a cinema, as YYYY-MM-DD, the same shape the API
    // sends, so pricing's release comparison is a string comparison. Uses the UTC getters after
    // shifting, as localHourAndDay does.
  export function localDateIso(instant: Date, timeZone: string): string {
    const shifted = new Date(instant.getTime() + offsetMs(timeZone, instant));
    return shifted.toISOString().slice(0, 10);
  }
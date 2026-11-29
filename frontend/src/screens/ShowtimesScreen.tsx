"use client";
import Link from "next/link";
import { Fragment, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import * as ToggleGroup from "@radix-ui/react-toggle-group";
import { Poster } from "@/components/Poster";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Skeleton } from "@/components/Skeleton";
import styles from "@/css/ShowtimesScreen.module.css";
import { useApi } from "@/hooks/useApi";
import { api } from "@/services/apiClient";
import type { Showtime } from "@/types/api";
import { clockTimeAt, dateAt, dayWords, money, runtime } from "@/utils/format";

export function ShowtimesScreen() {
  /* From the route, the same way SeatSelectionScreen reads its showtime id. */
  const cinemaId = Number(useParams().cinemaId);

  /* Two requests rather than one. The alternative is the showtimes response
     carrying its cinema on every row, which repeats the same building twelve
     times to save a round trip, and the two reads are independent so they run
     in parallel. The cinema is also what the page needs first: without its
     timezone, every time on this screen would be in the viewer's zone. */
  const cinema = useApi(() => api.getCinema(cinemaId), `cinema-${cinemaId}`);

  /* Which days have anything on, from the server, on the cinema's own calendar.
     The strip is built from this rather than from ten days counted in the
     browser, so it can never offer a day the cinema has nothing for, and it
     reaches exactly as far ahead as the data does. */
  const days = useApi(() => api.showtimeDays(cinemaId), `days-${cinemaId}`);
  /* The picked day lives in the URL (?date=), not in component state, so a
     refresh, a shared link and the back button all keep it. */
  const picked = useSearchParams().get("date");
  const dayList = days.data ?? [];

  /* The URL's day if it still has screenings, otherwise the first day that
     does. A stale or hand-typed date cannot leave the page on an empty day. */
  const date =
    picked !== null && dayList.some((day) => day.date === picked)
      ? picked
      : (dayList[0]?.date ?? null);

  /* The browser's history API rather than router.replace, which asks the Next
     server for the page again and leaves the click unanswered until it does.
     Next keeps useSearchParams in step with this. Replace, not push: back
     should leave the cinema, not step through every day looked at. */
  function pickDay(next: string) {
    /* Radix sends "" when the selected day is clicked again. One day is
       always selected here, so that is ignored. */
    if (next) window.history.replaceState(null, "", `?date=${next}`);
  }

  /* One day's screenings. useApi has no "do not fetch yet", so with no day the
     fetch resolves an empty list, the same trick the cinemas screen uses. */
  const showtimes = useApi<Showtime[]>(
    () => (date === null ? Promise.resolve([]) : api.listShowtimes(cinemaId, date)),
    date === null ? `showtimes-${cinemaId}:none` : `showtimes-${cinemaId}:${date}`,
  );

  /* The last day that finished loading, kept on screen while the next one is
     fetched so the page does not collapse to skeletons on every click. Set
     during render, React's pattern for state that follows other state. */
  const [held, setHeld] = useState<{ cinemaId: number; list: Showtime[] } | null>(
    null,
  );
  if (date !== null && showtimes.data && held?.list !== showtimes.data) {
    setHeld({ cinemaId, list: showtimes.data });
  }
  const list =
    showtimes.data ?? (held?.cinemaId === cinemaId ? held.list : null);

  /* The API returns a flat list; the screen shows them grouped under each film. */
  const byFilm = new Map<string, Showtime[]>();
  for (const showtime of list ?? []) {
    byFilm.set(showtime.filmTitle, [...(byFilm.get(showtime.filmTitle) ?? []), showtime]);
  }

  const zone = cinema.data?.timezone;

  /* "Today" is a question about where the cinema is, not where the viewer is.
     At 23:30 in Liverpool it is already tomorrow in Jaipur, and a chip that
     says otherwise contradicts the times underneath it. */
  const today = zone ? dateAt(new Date().toISOString(), zone) : null;

  const heading =
    date === null
      ? null
      : dayWords(date, { weekday: "long", day: "numeric", month: "long" });

  const error = cinema.error ?? days.error ?? showtimes.error;
  const loading =
    cinema.loading || days.loading || (date !== null && showtimes.loading);
  /* True when what is on screen belongs to the previously selected day. */
  const stale = loading && list !== null && list.length > 0;
  const nothingOn = !loading && !error && (showtimes.data?.length ?? 0) === 0;

  return (
    <div className={styles.page}>
      <p className={styles.back}>
        <Link href="/">All cinemas</Link>
      </p>

      <h1 className={styles.title}>{cinema.data?.name ?? "What's on"}</h1>
      <div className={styles.subtitle}>
        <span>{cinema.data?.city ?? "Loading"}</span>
        {/* The cinema is real, an OpenStreetMap building. Its schedule is not:
            the seeder invents it. Said here, before the times. */}
        <span className={styles.demoNote}>
          Demo data, not this cinema&apos;s real schedule
        </span>
      </div>

      {dayList.length > 0 && (
        <div className={styles.dayBar}>
          {/* Radix gives the strip one Tab stop and arrow keys between days. */}
          <ToggleGroup.Root
            type="single"
            value={date ?? ""}
            onValueChange={pickDay}
            className={styles.days}
            aria-label="Day"
          >
            {dayList.map((day, index) => {
              const month = dayWords(day.date, { month: "short" });
              const newMonth =
                index === 0 ||
                day.date.slice(0, 7) !== dayList[index - 1].date.slice(0, 7);
              const count = `${day.showtimes} ${day.showtimes === 1 ? "show" : "shows"}`;

              return (
                <Fragment key={day.date}>
                  {newMonth && (
                    <span className={styles.month} aria-hidden>
                      {month}
                    </span>
                  )}
                  <ToggleGroup.Item
                    value={day.date}
                    className={styles.day}
                    aria-label={`${dayWords(day.date, {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })}, ${count}`}
                  >
                    <span className={styles.dayName}>
                      {day.date === today
                        ? "Today"
                        : dayWords(day.date, { weekday: "short" })}
                    </span>
                    <span className={styles.dayDate}>
                      {dayWords(day.date, { day: "numeric" })}
                    </span>
                    <span className={styles.dayCount}>{count}</span>
                  </ToggleGroup.Item>
                </Fragment>
              );
            })}
          </ToggleGroup.Root>
        </div>
      )}

      {heading && (
        <div className={styles.headingRow}>
          <h2 className={styles.heading} aria-live="polite">
            {heading}
          </h2>
          <span>Times are local to the cinema</span>
        </div>
      )}

      {loading && !stale && (
        <div className={styles.skeletons} aria-busy aria-label="Loading showtimes">
          <Skeleton height="112px" />
          <Skeleton height="112px" />
        </div>
      )}

      {error && (
        <ErrorState
          error={error}
          title="Could not load showtimes."
          onRetry={() => {
            cinema.reload();
            days.reload();
            showtimes.reload();
          }}
        />
      )}

      {/* A real cinema with nothing scheduled, which is a different answer from
          a cinema that does not exist: that one arrives as a 404 and renders
          above as an error. */}
      {nothingOn && (
        <EmptyState
          title="Nothing on here."
          detail="Try another cinema, or check back later."
        >
          <Link href="/">All cinemas</Link>
        </EmptyState>
      )}

      {zone && !error && (
        /* inert while stale: the old day's times are under the new day's
           heading, so they must not be clickable or focusable. */
        <div className={stale ? styles.stale : undefined} inert={stale} aria-busy={stale}>
          {[...byFilm.entries()].map(([film, forFilm]) => (
            <section key={film} className={styles.film}>
              {/* Off the first screening of the group. Every screening of one
                  film carries the same poster path, so which one is arbitrary. */}
              <div className={styles.filmPoster}>
                <Poster posterPath={forFilm[0].posterPath} title={film} size="w185" />
              </div>

              <div className={styles.filmBody}>
                <h3 className={styles.filmTitle}>{film}</h3>
                <p className={styles.filmMeta}>{runtime(forFilm[0].runtimeMinutes)}</p>

                <ul className={styles.times}>
                  {forFilm.map((showtime) => (
                    <li key={showtime.id}>
                      <ShowtimeCard showtime={showtime} timeZone={zone} />
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/* Lives here rather than in components/ because nothing else renders one.
   Move it if that changes. */
function ShowtimeCard({
  showtime,
  timeZone,
}: {
  showtime: Showtime;
  timeZone: string;
}) {
  const soldOut = showtime.seatsAvailable === 0;
  const nearlyFull = !soldOut && showtime.seatsAvailable <= 12;

  const body = (
    <>
      <span className={styles.cardTop}>
        <span className={soldOut ? styles.timeGone : styles.time}>
          {clockTimeAt(showtime.startsAt, timeZone)}
        </span>
        <span className={styles.price}>
          {money(showtime.priceMinor, showtime.currency)}
        </span>
      </span>

      <span className={styles.screenName}>{showtime.screenName}</span>

      <span className={nearlyFull ? styles.seatsLow : styles.seats}>
        {soldOut
          ? "Sold out"
          : nearlyFull
            ? `Nearly full · ${showtime.seatsAvailable} left`
            : `${showtime.seatsAvailable} of ${showtime.seatsTotal} left`}
      </span>
    </>
  );

  if (soldOut) {
    return <div className={styles.cardGone}>{body}</div>;
  }

  return (
    <Link
      href={`/showtimes/${showtime.id}`}
      className={nearlyFull ? styles.cardLow : styles.card}
    >
      {body}
    </Link>
  );
}
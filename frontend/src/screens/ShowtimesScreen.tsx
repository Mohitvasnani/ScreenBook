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
  // From the route, the way SeatSelectionScreen reads its showtime id.
  const cinemaId = Number(useParams().cinemaId);

  // Two independent requests that run in parallel, instead of repeating the cinema on every
  // showtime row. The cinema is needed first: without its timezone, every time would show in the
  // viewer's zone.
  const cinema = useApi(() => api.getCinema(cinemaId), `cinema-${cinemaId}`);

  // Which days have anything on, from the server, on the cinema's own calendar. The strip never
  // offers an empty day and reaches exactly as far ahead as the data.
  const days = useApi(() => api.showtimeDays(cinemaId), `days-${cinemaId}`);
  // The picked day lives in the URL (?date=), so a refresh, a shared link and back all keep it.
  const picked = useSearchParams().get("date");
  const dayList = days.data ?? [];

  // The URL's day if it still has screenings, otherwise the first day that does, so a stale or
  // typed date cannot land on an empty day.
  const date =
    picked !== null && dayList.some((day) => day.date === picked)
      ? picked
      : (dayList[0]?.date ?? null);

  // The history API, not router.replace, which asks the Next server again and leaves the click
  // unanswered. Replace, not push, so back leaves the cinema instead of stepping through days.
  function pickDay(next: string) {
    // Radix sends an empty value when the selected day is clicked again. One day is always
    // selected, so it is ignored.
    if (next) window.history.replaceState(null, "", `?date=${next}`);
  }

  // One day's screenings. With no day the fetch resolves an empty list, the same trick as the
  // cinemas screen.
  const showtimes = useApi<Showtime[]>(
    () => (date === null ? Promise.resolve([]) : api.listShowtimes(cinemaId, date)),
    date === null ? `showtimes-${cinemaId}:none` : `showtimes-${cinemaId}:${date}`,
  );

  // The last day that finished loading, kept on screen while the next loads so the page does not
  // collapse to skeletons. Set during render, React's pattern for state that follows state.
  const [held, setHeld] = useState<{ cinemaId: number; list: Showtime[] } | null>(
    null,
  );
  if (date !== null && showtimes.data && held?.list !== showtimes.data) {
    setHeld({ cinemaId, list: showtimes.data });
  }
  const list =
    showtimes.data ?? (held?.cinemaId === cinemaId ? held.list : null);

  // The API returns a flat list; the screen groups it under each film.
  const byFilm = new Map<string, Showtime[]>();
  for (const showtime of list ?? []) {
    byFilm.set(showtime.filmTitle, [...(byFilm.get(showtime.filmTitle) ?? []), showtime]);
  }

  const zone = cinema.data?.timezone;

  // "Today" is where the cinema is, not where the viewer is. At 23:30 in Liverpool it is already
  // tomorrow in Jaipur.
  const today = zone ? dateAt(new Date().toISOString(), zone) : null;

  const heading =
    date === null
      ? null
      : dayWords(date, { weekday: "long", day: "numeric", month: "long" });

  const error = cinema.error ?? days.error ?? showtimes.error;
  const loading =
    cinema.loading || days.loading || (date !== null && showtimes.loading);
  // True when what is on screen belongs to the previously selected day.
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
        {/* The cinema is a real OpenStreetMap building. Its schedule is invented by the seeder,
           and the page says so before the times. */}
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

      {/* A real cinema with nothing scheduled is a different answer from one that does not
         exist, which is a 404 shown above as an error. */}
      {nothingOn && (
        <EmptyState
          title="Nothing on here."
          detail="Try another cinema, or check back later."
        >
          <Link href="/">All cinemas</Link>
        </EmptyState>
      )}

      {zone && !error && (
        // inert while stale: the old day's times sit under the new heading, so they must not be
        // clickable or focusable.
        <div className={stale ? styles.stale : undefined} inert={stale} aria-busy={stale}>
          {[...byFilm.entries()].map(([film, forFilm]) => (
            <section key={film} className={styles.film}>
              {/* Taken from the first screening of the group. All screenings of a film share a
                 poster path. */}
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

// Lives here because nothing else renders one. Move it if that changes.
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
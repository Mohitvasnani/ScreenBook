"use client";
import Link from "next/link";
import { useState } from "react";
import { useParams } from "next/navigation";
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
  const [picked, setPicked] = useState<string | null>(null);
  const dayList = days.data ?? [];

  /* The viewer's pick if that day still has screenings, otherwise the first day
     that does. Derived rather than stored, so a pick for a day that has since
     emptied cannot leave the page on a heading with nothing under it. */
  const date =
    picked !== null && dayList.some((day) => day.date === picked)
      ? picked
      : (dayList[0]?.date ?? null);

  /* One day's screenings. useApi has no "do not fetch yet", so with no day the
     fetch resolves an empty list, the same trick the cinemas screen uses. */
  const showtimes = useApi<Showtime[]>(
    () => (date === null ? Promise.resolve([]) : api.listShowtimes(cinemaId, date)),
    date === null ? `showtimes-${cinemaId}:none` : `showtimes-${cinemaId}:${date}`,
  );

  /* The API returns a flat list; the screen shows them grouped under each film. */
  const byFilm = new Map<string, Showtime[]>();
  for (const showtime of showtimes.data ?? []) {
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
  const nothingOn = !loading && !error && (showtimes.data?.length ?? 0) === 0;

  return (
    <div className={styles.page}>
      <p className={styles.back}>
        <Link href="/">All cinemas</Link>
      </p>

      <h1 className={styles.title}>{cinema.data?.name ?? "What's on"}</h1>
      <p className={styles.subtitle}>
        {cinema.data
          ? [cinema.data.city, heading].filter(Boolean).join(" · ")
          : "Loading"}
      </p>

      {/* The cinema is real, an OpenStreetMap building. Its schedule is not:
          the seeder invents it. Said here, beside the times, because this is
          the page where someone would take them for the real thing. */}
      <p className={styles.demoNote}>
        Demo data. These times, seats and prices are generated for this
        project. They are not this cinema&apos;s real schedule.
      </p>

      {dayList.length > 0 && (
        <div className={styles.days} role="group" aria-label="Day">
          {dayList.map((day) => {
            const on = day.date === date;
            const label =
              day.date === today
                ? "Today"
                : dayWords(day.date, { weekday: "short" });

            return (
              <button
                key={day.date}
                type="button"
                className={on ? `${styles.day} ${styles.dayOn}` : styles.day}
                aria-pressed={on}
                onClick={() => setPicked(day.date)}
              >
                <span className={styles.dayName}>{label}</span>
                <span className={styles.dayDate}>
                  {dayWords(day.date, { day: "numeric", month: "short" })}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {loading && (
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

      {zone &&
        [...byFilm.entries()].map(([film, forFilm]) => (
                   <section key={film} className={styles.film}>
            <div className={styles.filmHeader}>
              {/* Off the first screening of the group. Every screening of one
                  film carries the same poster path, so which one is arbitrary. */}
              <div className={styles.filmPoster}>
                <Poster posterPath={forFilm[0].posterPath} title={film} size="w185" />
              </div>

              <div>
                <h2 className={styles.filmTitle}>{film}</h2>
                <p className={styles.filmMeta}>{runtime(forFilm[0].runtimeMinutes)}</p>
              </div>
            </div>

            <ul className={styles.times}>
              {forFilm.map((showtime) => (
                <li key={showtime.id}>
                  <ShowtimeCard showtime={showtime} timeZone={zone} />
                </li>
              ))}
            </ul>
          </section>
        ))}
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
  const filled = 1 - showtime.seatsAvailable / showtime.seatsTotal;

  const body = (
    <>
      <span className={soldOut ? styles.timeGone : styles.time}>
        {clockTimeAt(showtime.startsAt, timeZone)}
      </span>

      <span className={styles.meta}>
        <span>{showtime.screenName}</span>
        <span className="tnum">{money(showtime.priceMinor, showtime.currency)}</span>
      </span>

      <span className={styles.gauge} aria-hidden>
        <span className={styles.gaugeFill} style={{ width: `${filled * 100}%` }} />
      </span>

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
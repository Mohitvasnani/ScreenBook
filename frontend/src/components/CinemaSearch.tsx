"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import styles from "@/css/CinemaSearch.module.css";
import { useApi } from "@/hooks/useApi";
import { api } from "@/services/apiClient";
import type { Cinema, CinemaCity, FilmSuggestion } from "@/types/api";

// Search over what is already loaded. Cities come from /api/cinemas/cities and cinemas from the
// loaded country, so filtering them needs no endpoint. Films are searched on the server through
// GET /api/films/suggest, scoped by country and sent once typing pauses.

// Each group is capped separately, so a city is never pushed off the list by eight matching
// cinemas.
const CITY_LIMIT = 5;
const CINEMA_LIMIT = 7;
const FILM_LIMIT = 4;

type Result =
  | { kind: "city"; key: string; city: CinemaCity }
  | { kind: "film"; key: string; film: FilmSuggestion }
  | { kind: "cinema"; key: string; cinema: Cinema };

// Matches a prefix first, then anywhere, so "liv" offers Liverpool before a cinema with "Olive"
// in its name.
function rank(haystack: string, needle: string): number {
  const text = haystack.toLowerCase();
  const at = text.indexOf(needle);
  if (at < 0) return -1;
  return at === 0 ? 0 : 1;
}

export function CinemaSearch({
  cinemas,
  cities,
  selectedCity,
  country,
  onPickCity,
  onPickFilm,
}: {
  cinemas: Cinema[];
  cities: CinemaCity[];
  selectedCity: string | null;
  // The chosen country, or null for none. Scopes the film search.
  country: string | null;
  onPickCity: (city: CinemaCity) => void;
  onPickFilm: (film: FilmSuggestion) => void;
}) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const holder = useRef<HTMLDivElement>(null);

  const needle = query.trim().toLowerCase();

  // The text the film request is for, trailing the box by 250 ms. Set inside the timer callback,
  // not the effect body, to avoid a synchronous set-state in an effect.
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSettled(needle), 250);
    return () => clearTimeout(timer);
  }, [needle]);

  // useApi has no "do not fetch yet", so under two characters it resolves an empty list. A failed
  // film search is dropped on purpose: cities and cinemas still work.
  const filmFetch = useApi<FilmSuggestion[]>(
    () =>
      settled.length < 2
        ? Promise.resolve([])
        : api.suggestFilms(settled, country ?? undefined),
    `films:${settled}:${country ?? "all"}`,
  );

  const results = useMemo<Result[]>(() => {
    if (needle.length < 2) return [];

    const cityHits = cities
      .map((city) => ({ city, score: rank(city.city, needle) }))
      .filter(({ score }) => score >= 0)
      .sort((a, b) => a.score - b.score || b.city.cinemaCount - a.city.cinemaCount)
      .slice(0, CITY_LIMIT)
      .map<Result>(({ city }) => ({
        kind: "city",
        key: `city:${city.country}:${city.state}:${city.city}`,
        city,
      }));

    // Cinemas match on their own name only. Matching the city name too would list every cinema in
    // a city under a city row that already says it.
    const cinemaHits = cinemas
      .map((cinema) => ({ cinema, score: rank(cinema.name, needle) }))
      .filter(({ score }) => score >= 0)
      .sort(
        (a, b) =>
          a.score - b.score ||
          a.cinema.name.localeCompare(b.cinema.name) ||
          a.cinema.city.localeCompare(b.cinema.city),
      )
      .slice(0, CINEMA_LIMIT)
      .map<Result>(({ cinema }) => ({
        kind: "cinema",
        key: `cinema:${cinema.id}`,
        cinema,
      }));

    // The server's answer is for the text as it was 250 ms ago, so rows that no longer match the
    // box are dropped.
    const filmHits = (filmFetch.data ?? [])
      .filter((film) => film.title.toLowerCase().includes(needle))
      .slice(0, FILM_LIMIT)
      .map<Result>((film) => ({ kind: "film", key: `film:${film.id}`, film }));

    return [...cityHits, ...filmHits, ...cinemaHits];
  }, [cinemas, cities, needle, filmFetch.data]);

  // Reset the highlight to the top whenever the list changes, or Enter takes whichever row
  // inherited the index.
  useEffect(() => {
    setActive(0);
  }, [needle]);

  // Close on an outside press, not blur. Blur fires before the click is handled, so the result
  // would unmount under the pointer.
  useEffect(() => {
    if (!open) return;

    function onDown(event: PointerEvent) {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function choose(result: Result) {
    setOpen(false);

    if (result.kind === "city") {
      // The query stays in the box on purpose: the city is now the heading and the filter, and
      // clearing it would make the control forget what the page shows.
      setQuery(result.city.city);
      onPickCity(result.city);
      return;
    }

    if (result.kind === "film") {
      // The film stays in the box too, for the same reason: it is now the filter.
      setQuery(result.film.title);
      onPickFilm(result.film);
      return;
    }

    // A cinema navigates, unlike a map dot, which opens a popup because a dot can be hit by
    // accident. A name you typed and pressed is not an accident.
    router.push(`/cinemas/${result.cinema.id}`);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (results.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const picked = results[active];
      if (picked) choose(picked);
    }
  }

  const expanded = open && results.length > 0;

  return (
    <div className={styles.holder} ref={holder}>
      {/* A combobox, not an input with a list under it. The roles tell a screen reader that
         typing changes the options and which row Enter will take. */}
      <input
        type="text"
        className={styles.input}
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          expanded ? `${listId}-${active}` : undefined
        }
        aria-label="Search cities, films and cinemas"
        placeholder={
          selectedCity ? `Showing ${selectedCity}. Search again` : "Search a city, film or cinema"
        }
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        autoComplete="off"
        enterKeyHint="search"
      />

      {/* Always rendered, so a screen reader has something to announce into. */}
      <div className={styles.status} role="status" aria-live="polite">
        {needle.length >= 2 && results.length === 0
          ? "Nothing matches that."
          : ""}
      </div>

      {expanded && (
        <ul className={styles.list} id={listId} role="listbox">
          {results.map((result, index) => (
            <li
              key={result.key}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={
                index === active ? `${styles.option} ${styles.optionOn}` : styles.option
              }
                            onMouseDown={(event) => {
                // Keeps focus in the input, so the outside-press handler does not race the pick.
                event.preventDefault();
              }}
              onClick={() => choose(result)}
              onPointerEnter={() => setActive(index)}
            >
              {result.kind === "city" ? (
                <>
                  <span className={styles.name}>{result.city.city}</span>
                  <span className={styles.meta}>
                    {result.city.cinemaCount}{" "}
                    {result.city.cinemaCount === 1 ? "cinema" : "cinemas"} ·{" "}
                    {result.city.state}
                  </span>
                </>
              ) : result.kind === "film" ? (
                <>
                  <span className={styles.name}>{result.film.title}</span>
                  {/* Description is display only: it tells two films apart and nothing searches
                     on it. One line, cut short. */}
                  <span className={`${styles.meta} ${styles.clamp}`}>
                    Film · {result.film.runtimeMinutes} min
                    {result.film.overview ? ` · ${result.film.overview}` : ""}
                  </span>
                </>
              ) : (
                <>
                  <span className={styles.name}>{result.cinema.name}</span>
                  <span className={styles.meta}>
                    {result.cinema.city}, {result.cinema.state}
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

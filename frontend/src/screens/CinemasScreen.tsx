"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { Fragment, useMemo, useState } from "react";
import { CinemaSearch } from "@/components/CinemaSearch";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Skeleton } from "@/components/Skeleton";
import { RouteLegend } from "@/components/RouteLegend";
import styles from "@/css/CinemasScreen.module.css";
import { useApi } from "@/hooks/useApi";
import { useRoadRoute } from "@/hooks/useRoadRoute";
import { api } from "@/services/apiClient";
import type { Cinema, CinemaCity, CinemasWithin, FilmSuggestion } from "@/types/api";
import { distance, money } from "@/utils/format";
import { MARKETS,  type Market } from "@/utils/markets";
import {
  metresBetween,
  pickCinemas,
  ROUTE_LABELS,
  routeFigure,
  type Route,
} from "@/utils/routes";

// Loaded on demand: MapLibre is large and needs a browser window, so it stays out of other pages'
// bundles.
const CinemaMap = dynamic(
  () => import("@/components/CinemaMap").then((m) => m.CinemaMap),
  { ssr: false, loading: () => null },
);
// 10 km is the middle option because it matches the server's default radius.
const RADII = [5_000, 10_000, 15_000] as const;

// Geolocation as a promise. Low accuracy and a short timeout, since a rough position is enough to
// pick a cinema.
function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("This browser cannot report a location."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      timeout: 8_000,
      maximumAge: 5 * 60 * 1000,
    });
  });
}

// Plain messages per error code. Code 1 is a choice, not a failure, so it gets no nagging.
function geolocationMessage(error: unknown): string {
  if (typeof GeolocationPositionError !== "undefined" && error instanceof GeolocationPositionError) {
    switch (error.code) {
      case error.PERMISSION_DENIED:
        return "Location is off for this site, so pick a city instead.";
      case error.POSITION_UNAVAILABLE:
        return "Your browser could not work out where you are. Pick a city instead.";
      case error.TIMEOUT:
        return "Finding your location took too long. Try again, or pick a city.";
    }
  }
  return error instanceof Error ? error.message : "Could not find your location.";
}

// The API returns cinemas ordered by city then name, so insertion order is already grouped.
function groupByCity(cinemas: Cinema[]): [string, Cinema[]][] {
  const byCity = new Map<string, Cinema[]>();
  for (const cinema of cinemas) {
    byCity.set(cinema.city, [...(byCity.get(cinema.city) ?? []), cinema]);
  }
  return [...byCity.entries()];
}

export function CinemasScreen() {
  // City rows carry each city's centroid, which search and the radius origin both use.
  const { data: cityRows } = useApi(() => api.cinemaCities(), "cities");

  // The chosen country, or null for none.
  const [market, setMarket] = useState<Market | null>("GB");

  // A film picked in search. Narrows cinemas to those with a screening still to come.
  const [film, setFilm] = useState<FilmSuggestion | null>(null);

  // Cinemas for the chosen country or film. Nothing is fetched while neither is set. The key
  // changes with them, so a new choice never shows the old list.
  const {
    data: loadedCinemas,
    error: cinemasError,
    loading: cinemasLoading,
    reload,
  } = useApi<Cinema[]>(
    () =>
      market === null && film === null
        ? Promise.resolve([])
        : api.listCinemas(market ?? undefined, film?.id),
    market === null && film === null
      ? "cinemas:none"
      : `cinemas:${market ?? "all"}:${film?.id ?? "any"}`,
  );

  // Memoised because the map's camera effect depends on this array.
  const data = useMemo(() => loadedCinemas ?? [], [loadedCinemas]);

  // Loading and error only matter once something is being fetched.
  const fetching = market !== null || film !== null;
  const loading = fetching && cinemasLoading;
  const error = fetching ? cinemasError : null;

  // The clicked cinema. attempt counts clicks so clicking again retries a failed route.
  const [selected, setSelected] = useState<{ id: number; attempt: number } | null>(null);
  const [city, setCity] = useState<string | null>(null);
  
  // What the camera should frame. The last action sets it, since props alone cannot say whether
    // a city or a radius came last.
  const [focus, setFocus] = useState<"selection" | "radius">("selection");

    // Location and radius are separate state, so changing the radius does not ask the browser for
    // location again.
  // The origin carries its own label (you, or a city name), so the sentence never has to guess.
  const [origin, setOrigin] = useState<
    { lat: number; lon: number; label: string } | null
  >(null);
  const [radius, setRadius] = useState<number>(10_000);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  // Radius results, keyed on origin and radius. No origin means nothing is fetched.
  const {
    data: withinRaw,
    error: withinError,
    loading: withinLoading,
  } = useApi<CinemasWithin | null>(
    () =>
      origin === null
        ? Promise.resolve(null)
        : api.cinemasWithin(origin.lat, origin.lon, radius),
    origin === null ? "within:idle" : `within:${origin.lat},${origin.lon},${radius}`,
  );

  // With a film chosen, radius results show only cinemas playing it. Until those load, show them
  // unfiltered to avoid a false empty result.
  const within = useMemo<CinemasWithin | null>(() => {
    if (withinRaw === null || film === null || cinemasLoading) return withinRaw;
    const showing = new Set(data.map((cinema) => cinema.id));
    return {
      ...withinRaw,
      cinemas: withinRaw.cinemas.filter((cinema) => showing.has(cinema.id)),
      nearestOutside:
        withinRaw.nearestOutside && showing.has(withinRaw.nearestOutside.id)
          ? withinRaw.nearestOutside
          : null,
    };
  }, [withinRaw, film, cinemasLoading, data]);

  // Geolocation only. Locating and querying fail separately, with separate messages.
  async function locate() {
    setSelected(null);
    setFocus("radius");
    setLocationError(null);
    setLocating(true);
    try {
      const position = await currentPosition();
      setOrigin({
        lat: position.coords.latitude,
        lon: position.coords.longitude,
        label: "you",
      });
    } catch (failure) {
      setOrigin(null);
      setLocationError(geolocationMessage(failure));
    } finally {
      setLocating(false);
    }
  }

  // Pressing the chosen country again clears it. The city clears in the same handler so the list
  // does not flash a mismatched city.
  function chooseMarket(next: Market) {
    if (next === market) return;
    setSelected(null);
    setMarket(next);
    setCity(null);
    setOrigin(null);
    setFocus("selection");
  }

  // Picking a city also sets its country, so the heading and list match the camera.
  function chooseCity(name: string) {
    setSelected(null);
    setCity(name);
    setOrigin(null);
    setFocus("selection");
    if (market === null) {
      // Looked up in the city rows because no cinemas are loaded yet. A name shared by both
      // countries takes the first row.
      const found = (cityRows ?? []).find((row) => row.city === name);
      if (found) setMarket(found.country);
    }
  }

  // A film keeps the current country and city. The route is dropped because its pins may
  // disappear.
  function chooseFilm(next: FilmSuggestion) {
    setSelected(null);
    setFilm(next);
    setFocus("selection");
  }

  // Search results already carry the country, so no cinema lookup is needed.
  function chooseCityRow(row: CinemaCity) {
    setSelected(null);
    setMarket(row.country);
    setCity(row.city);
    setOrigin(null);
    setFocus("selection");
  }

  const inMarket = useMemo(
   ()=> (data ?? []).filter((cinema) => market === null || cinema.country === market),
   [data, market],
  );

  // Memoised so the map's update effect does not re-run on every keystroke.
  const inRadiusIds = useMemo(
    () => (within?.cinemas ?? []).map((cinema) => cinema.id),
    [within],
  );

  // The three picks, memoised because the map depends on the array.
  const picks = useMemo(() => pickCinemas(within?.cinemas ?? []), [within]);

  // From-price lines for the popup and the three picks. Cinemas with no screening in the next 24
  // hours get no line.
  const pinNotes = useMemo(() => {
    const notes: Record<number, string> = {};
    const kindsById = new Map(picks.map((pick) => [pick.cinema.id, pick.kinds]));

    for (const cinema of within?.cinemas ?? []) {
      const kinds = kindsById.get(cinema.id);
      const price =
        cinema.fromPriceMinor === null
          ? null
          : money(cinema.fromPriceMinor, cinema.currency);

      if (kinds) {
        const label = kinds.map((kind) => ROUTE_LABELS[kind]).join(", ");
        notes[cinema.id] = price === null ? label : `${label} · from ${price}`;
      } else if (price !== null) {
        notes[cinema.id] = `Seats from ${price} today`;
      }
    }
    return notes;
  }, [within, picks]);

  // Price thirds within the current radius: 0 cheapest, 2 dearest. Relative, so it works in any
  // currency.
  const priceBands = useMemo(() => {
    const priced = (within?.cinemas ?? []).filter((c) => c.fromPriceMinor !== null);
    const sorted = priced.map((c) => c.fromPriceMinor as number).sort((a, b) => a - b);
    const bands: Record<number, number> = {};
    if (sorted.length < 3 || sorted[0] === sorted[sorted.length - 1]) return bands;
    const lo = sorted[Math.floor(sorted.length / 3)];
    const hi = sorted[Math.floor((2 * sorted.length) / 3)];
    for (const c of priced) {
      const p = c.fromPriceMinor as number;
      bands[c.id] = p <= lo ? 0 : p <= hi ? 1 : 2;
    }
    return bands;
  }, [within]);

  // Road route to the clicked cinema. Clicking is the request.
  const roadRoute = useRoadRoute(selected?.id ?? null, origin, selected?.attempt ?? 0);

  // At most one route. Nothing is drawn while it loads, so a straight line never flashes first.
  const routes = useMemo<Route[]>(() => {
    if (selected === null || origin === null) return [];
    if (roadRoute.road === undefined && !roadRoute.failed) return [];

    const cinema = data.find((row) => row.id === selected.id);
    if (!cinema) return [];

    return [
      {
        cinema: {
          id: cinema.id,
          name: cinema.name,
          latitude: cinema.latitude,
          longitude: cinema.longitude,
          country: cinema.country,
        },
        kind: picks.find((pick) => pick.cinema.id === cinema.id)?.kinds[0] ?? null,
        straightMetres: metresBetween(origin, {
          lat: cinema.latitude,
          lon: cinema.longitude,
        }),
        road: roadRoute.road,
      },
    ];
  }, [selected, origin, roadRoute.road, roadRoute.failed, data, picks]);

  // The note under the key. A failed route draws a straight line and says so.
  const routeNote = useMemo(() => {
    if (selected === null) return null;
    if (origin === null) return "Use my location to see the road route to a cinema.";
    if (roadRoute.loading) return "Finding the road route.";
    if (routes.length === 0) return null;
    const lead = routes[0].road
      ? `${routes[0].cinema.name}: ${routeFigure(routes[0])}`
      : `${routes[0].cinema.name}: ${routeFigure(routes[0])}. Road route unavailable, click the pin to retry.`;
    return lead;
  }, [selected, origin, roadRoute.loading, routes]);

  const cities = useMemo(() => cityRows ?? [], [cityRows]);
  const totalCinemas = useMemo(
    () => cities.reduce((sum, row) => sum + row.cinemaCount, 0),
    [cities],
  );

  // Matched on country as well as name, because two cities can share a name across countries.
  const selectedCityRow = useMemo<CinemaCity | null>(
    () =>
      cities.find(
        (row) => row.city === city && (market === null || row.country === market),
      ) ?? null,
    [cities, city, market],
  );

  const visible = city === null ? inMarket : inMarket.filter((c) => c.city === city);

  // With a country chosen, its cities. Otherwise both countries with their cities under each.
  const sections = (market === null ? MARKETS.map((m) => m.id) : [market]).map(
    (id) => ({
      id,
      label: MARKETS.find((m) => m.id === id)?.label ?? "",
      cities: groupByCity(visible.filter((cinema) => cinema.country === id)),
    }),
  );

  const sentence = market === null
    ? null
    : MARKETS.find((m) => m.id === market)?.inSentence ?? null;

  return (
    <>
      <section className={styles.hero}>
        {/* The map draws city pins from the city rows. Cinemas arrive as a prop and update
           through setData, so the map is never rebuilt. */}
        <div className={styles.globe}>
          {cities.length > 0 && (
            <CinemaMap
              cinemas={data}
              cityRows={cities}
              market={market}
              city={city}
              origin={origin}
              radiusMetres={radius}
              inRadiusIds={inRadiusIds}
              routes={routes}
              picks={picks}
              pinNotes={pinNotes}
              priceBands={priceBands}
              focus={focus}
              onPickCity={chooseCity}
              onPickCinema={(id) =>
                setSelected((last) => ({ id, attempt: (last?.attempt ?? 0) + 1 }))
              }
            />
          )}
        </div>

        {/* Decoration only. No pointer events, or the map cannot be dragged under the panel. */}
        <div className={styles.scrim} aria-hidden />
        <div className={styles.fade} aria-hidden />

        <div className={styles.panel}>
          <div className={styles.panelInner}>
            <span className={styles.eyebrow}>Cinemas</span>

            <h1 className={styles.title}>
              {sentence ? `Find a cinema in ${sentence}` : "Find a cinema"}
            </h1>

            <p className={styles.subtitle}>
              {sentence
                ? "Pick a city on the map or browse the list below."
                                : `Two countries, ${totalCinemas} cinemas. Pick one to open it up.`}
            </p>

            {/* aria-pressed, not a radio group: these buttons change the page, and pressing the
               pressed one clears it. */}
            <div className={styles.toggle} role="group" aria-label="Country">
              {MARKETS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={
                    option.id === market
                      ? `${styles.segment} ${styles.segmentOn}`
                      : styles.segment
                  }
                  aria-pressed={option.id === market}
                  onClick={() => chooseMarket(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>

            {/* Search works whether or not a country is chosen. */}
            <CinemaSearch
              cinemas={data}
              cities={cities}
              selectedCity={city}
              country={market}
              onPickCity={chooseCityRow}
              onPickFilm={chooseFilm}
            />

            {/* Shown as a filter with a way to remove it. The description is display only. */}
            {film && (
              <div className={styles.filmNote}>
                <span className={styles.filmNoteTitle}>Showing {film.title}</span>
                {film.overview && (
                  <p className={styles.filmNoteText}>{film.overview}</p>
                )}
                <button
                  type="button"
                  className={styles.locateButton}
                  onClick={() => {
                    setFilm(null);
                    setSelected(null);
                  }}
                >
                  Clear film
                </button>
              </div>
            )}

            <div className={styles.locate}>
                            <button
                type="button"
                className={styles.locateButton}
                onClick={locate}
                disabled={locating}
              >
                {/* Inline icon, hidden from screen readers because the label says it. */}
                <svg
                  aria-hidden
                  className={styles.locateIcon}
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
                {locating ? "Finding you..." : "Use my location"}
              </button>

              {/* A separate action from choosing a city, so browsing a city never switches on
                 radius mode. It also lets someone look around a city they are not in. */}
              {selectedCityRow && (
                <button
                  type="button"
                  className={styles.locateButton}
                  onClick={() => {
                    setLocationError(null);
                    setFocus("radius");
                    setOrigin({
                      lat: selectedCityRow.latitude,
                      lon: selectedCityRow.longitude,
                      label: selectedCityRow.city,
                    });
                  }}
                >
                  Search around {selectedCityRow.city}
                </button>
              )}

              {/* One button that clears everything. Pressing the chip of the current city
                 changes no state, so it would not move the camera. */}
              {(market !== null || city !== null || origin !== null || film !== null) && (
                <button
                  type="button"
                  className={styles.locateButton}
                  onClick={() => {
                    setMarket("GB");
                    setCity(null);
                    setFilm(null);
                    setOrigin(null);
                    setSelected(null);
                    setFocus("selection");
                  }}
                >
                  Back to the whole country
                </button>
              )}

              {/* Not an error. Declining location is a choice, and the list below still works. */}
              {locationError && (
                <p className={styles.locateNote} role="status">
                  {locationError}
                </p>
              )}

              {/* Shown only with an origin, since a radius needs a centre. */}
              {origin !== null && (
                <div className={styles.toggle} role="group" aria-label="Search radius">
                  {RADII.map((metres) => (
                    <button
                      key={metres}
                      type="button"
                      className={
                        metres === radius
                          ? `${styles.segment} ${styles.segmentOn}`
                          : styles.segment
                      }
                      aria-pressed={metres === radius}
                      onClick={() => {
                        setRadius(metres);
                        setFocus("radius");
                      }}
                    >
                      {metres / 1000} km
                    </button>
                  ))}
                </div>
              )}
            </div>

            
            <RouteLegend
              picks={picks}
              note={routeNote}
              showScale={Object.keys(priceBands).length > 0}
            />

            {picks.length === 0 && routeNote && (
              <p className={styles.locateNote} role="status">
                {routeNote}
              </p>
            )}

            {/* The map canvas cannot be read aloud, so the same cinemas are listed below as
               links. */}
            <p className={styles.note}>
              The map shows a pin for every city {sentence ? `in ${sentence}` : "in both countries"}, and
              the cinemas appear as you zoom in. Pick a city to list its cinemas below as links.
            </p>
          </div>
        </div>
      </section>

      <div className={styles.page}>
                {origin !== null && (
          <section className={styles.group}>
            <h2 className={styles.groupTitle}>
              Within {radius / 1000} km of {origin.label}
            </h2>

            {withinLoading && (
              <div className={styles.skeletons} aria-busy aria-label="Searching nearby">
                <Skeleton height="96px" />
              </div>
            )}

            {withinError && (
              <ErrorState error={withinError} title="Could not search near you." />
            )}

            {/* An empty radius gets a sentence and a card. radiusMetres is what the server
               actually searched, after clamping. */}
            {within && within.cinemas.length === 0 && (
              <>
                <EmptyState
                  title={`No cinemas within ${Math.round(within.radiusMetres / 1000)} km.`}
                />
                {within.nearestOutside && (
                  <ul className={styles.cards}>
                    <li>
                      <CinemaCard
                        cinema={within.nearestOutside}
                        metres={within.nearestOutside.distanceMetres}
                        fromPriceMinor={within.nearestOutside.fromPriceMinor}
                      />
                    </li>
                  </ul>
                )}
              </>
            )}

            {within && within.cinemas.length > 0 && (
              <ul className={styles.cards}>
                {within.cinemas.map((cinema) => (
                  <li key={cinema.id}>
                    <CinemaCard
                      cinema={cinema}
                      metres={cinema.distanceMetres}
                      fromPriceMinor={cinema.fromPriceMinor}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {loading && (
          <div className={styles.skeletons} aria-busy aria-label="Loading cinemas">
            <Skeleton height="96px" />
            <Skeleton height="96px" />
          </div>
        )}

        {error && (
          <ErrorState error={error} title="Could not load cinemas." onRetry={reload} />
        )}

        {fetching && !loading && !error && visible.length === 0 && (
          <EmptyState
            title={
              film
                ? `No cinemas in ${city ?? sentence ?? "either country"} are showing ${film.title}.`
                : `No cinemas in ${city ?? sentence ?? "the dataset"} yet.`
            }
          />
        )}

                {/* Nothing chosen: forty cities, and cinemas appear once one is picked. */}
        {city === null && film === null && (
          <CityIndex cities={cities} market={market} onPick={chooseCityRow} />
        )}

        {(city !== null || film !== null) &&
          sections.map((section) => (
            <Fragment key={section.id}>
              {/* Show the country heading only when more than one country is listed. */}
              {market === null && section.cities.length > 0 && (
                <h2 className={styles.countryTitle}>{section.label}</h2>
              )}

              {section.cities.map(([name, cinemas]) => (
                <section key={`${section.id}-${name}`} className={styles.group}>
                  {market === null ? (
                    <h3 className={styles.groupTitle}>{name}</h3>
                  ) : (
                    <h2 className={styles.groupTitle}>{name}</h2>
                  )}

                  <ul className={styles.cards}>
                    {cinemas.map((cinema) => (
                      <li key={cinema.id}>
                        <CinemaCard cinema={cinema} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}

            </Fragment>
          ))}
      </div>
    </>
  );
}

// The opening list: forty cities from /api/cinemas/cities, biggest first. A city is a button
// because choosing one changes this page.
function CityIndex({
  cities,
  market,
  onPick,
}: {
  cities: CinemaCity[];
  market: Market | null;
  onPick: (row: CinemaCity) => void;
}) {
  const groups = MARKETS.filter((m) => market === null || m.id === market)
    .map((m) => ({
      id: m.id,
      label: m.label,
      rows: cities
        .filter((row) => row.country === m.id)
        .sort((a, b) => b.cinemaCount - a.cinemaCount || a.city.localeCompare(b.city)),
    }))
    .filter((group) => group.rows.length > 0);

  return (
    <>
      {groups.map((group) => (
        <Fragment key={group.id}>
          {market === null && <h2 className={styles.countryTitle}>{group.label}</h2>}
          <ul className={styles.cards}>
            {group.rows.map((row) => (
              <li key={`${row.country}-${row.state}-${row.city}`}>
                <button
                  type="button"
                  className={`${styles.card} ${styles.cardButton}`}
                  onClick={() => onPick(row)}
                >
                  <span className={styles.cardName}>{row.city}</span>
                  <span className={styles.cardMeta}>
                    <span>
                      {row.cinemaCount} {row.cinemaCount === 1 ? "cinema" : "cinemas"}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
    </>
  );
}

// metres and fromPriceMinor are optional because a radius result knows more than a city one. !=
// null covers both null (no screening in the window) and undefined (not asked), which render the
// same.
function CinemaCard({
  cinema,
  metres,
  fromPriceMinor,
}: {
  cinema: Cinema;
  metres?: number;
  fromPriceMinor?: number | null;
}) {
  return (
    <Link href={`/cinemas/${cinema.id}`} className={styles.card}>
      <span className={styles.cardName}>{cinema.name}</span>

      <span className={styles.cardMeta}>
        <span>
          {cinema.screenCount} {cinema.screenCount === 1 ? "screen" : "screens"}
        </span>
        {fromPriceMinor != null && (
          <span className={`${styles.badge} tnum`}>
            from {money(fromPriceMinor, cinema.currency)}
          </span>
        )}
        {metres !== undefined && (
          <span className={`${styles.badge} tnum`}>{distance(metres, cinema.country)}</span>
        )}
      </span>

      <span className={styles.cardWhere}>
        {cinema.city}, {cinema.state}
      </span>
    </Link>
  );
}
import type { CinemaRoute, NearestCinema } from "@/types/api";
import { distance } from "@/utils/format";

export type RouteKind = "nearest" | "cheapest" | "furthest";

/* A cinema that won a category in the radius result. One entry per distinct
   cinema, so a cinema that wins two categories is one pick with two kinds.
   kinds is never empty and runs nearest, cheapest, furthest, so kinds[0] is
   the one that colours the pin.

   Named RoutePick rather than Pick, which TypeScript already owns. */
export type RoutePick = {
  cinema: NearestCinema;
  kinds: RouteKind[];
};

/* Where a route ends. Only what the map and the label need, so a row from the
   full list and a row from the radius query both fit. */
export type RouteCinema = {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country: "GB" | "IN";
};

/* The route to the one cinema the viewer clicked. */
export type Route = {
  cinema: RouteCinema;
  /* The pick colour, when the clicked cinema is also a pick. Null draws the
     line in the neutral colour. */
  kind: RouteKind | null;
  /* Straight-line metres from the origin. Used for the label only when the
     road route could not be had, and then it says so. */
  straightMetres: number;
  /* Set once the road route has been fetched. Without it the line is straight. */
  road?: CinemaRoute;
};

/* None of these is near the accent, which means a cinema everywhere else on
   the map. */
export const ROUTE_COLOURS: Record<RouteKind, string> = {
  nearest: "#4cc9f0",
  cheapest: "#43d17a",
  furthest: "#b388ff",
};

export const ROUTE_LABELS: Record<RouteKind, string> = {
  nearest: "Nearest",
  cheapest: "Cheapest",
  furthest: "Furthest",
};

type Priced = NearestCinema & { fromPriceMinor: number };

function isPriced(cinema: NearestCinema): cinema is Priced {
  return cinema.fromPriceMinor !== null;
}

/* Every comparison ends on the id, so the same rows always give the same
   picks whatever order the server sent them in. */
export function pickCinemas(cinemas: NearestCinema[]): RoutePick[] {
  const byDistance = [...cinemas].sort(
    (a, b) => a.distanceMetres - b.distanceMetres || a.id - b.id,
  );

  const nearest = byDistance[0];
  if (!nearest) return [];

  /* One cinema is trivially the nearest. Calling it the furthest as well
     says nothing. */
  const furthest = byDistance.length > 1 ? byDistance[byDistance.length - 1] : undefined;

  /* Null means no screening in the from-price window, so that cinema has no
     price to compare. All rows in a radius share a currency, so the minor
     units are comparable. A price tie goes to the closer cinema. */
  const cheapest = cinemas
    .filter(isPriced)
    .sort(
      (a, b) =>
        a.fromPriceMinor - b.fromPriceMinor ||
        a.distanceMetres - b.distanceMetres ||
        a.id - b.id,
    )[0];

  const picks: [RouteKind, NearestCinema | undefined][] = [
    ["nearest", nearest],
    ["cheapest", cheapest],
    ["furthest", furthest],
  ];

  /* Keyed by id, so a cinema that wins two categories is one pick with two
     kinds rather than two pins on top of each other. */
  const found = new Map<number, RoutePick>();
  for (const [kind, cinema] of picks) {
    if (!cinema) continue;
    const seen = found.get(cinema.id);
    if (seen) {
      seen.kinds.push(kind);
    } else {
      found.set(cinema.id, { cinema, kinds: [kind] });
    }
  }

  return [...found.values()];
}

/* The sphere radius PostGIS uses, the same one CinemaMap draws the ring with,
   so every distance on this screen is measured on one model. */
const EARTH_RADIUS_M = 6_371_008.8;

/* Great-circle metres between two points. Only the fallback label needs it:
   a cinema outside the radius has no distance from the server. */
export function metresBetween(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/* The figure shown on the route's label: distance only. Without a road route
   the line is straight and the label says so, so a straight line is never
   passed off as a route. */
export function routeFigure(route: Route): string {
  const { country } = route.cinema;
  if (!route.road) return `Straight line · ${distance(route.straightMetres, country)}`;

  return distance(route.road.distanceMetres, country);
}

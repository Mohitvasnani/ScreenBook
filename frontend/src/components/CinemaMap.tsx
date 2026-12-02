"use client";

// maplibre-gl 6 has no default export. Import MapLibreMap, not Map, which would shadow the built-
// in Map used elsewhere.
import { GeoJSONSource, LngLatBounds, MapLibreMap, Popup, setWorkerUrl } from "maplibre-gl";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import styles from "@/css/CinemaMap.module.css";
import type { Cinema, CinemaCity } from "@/types/api";
import {
  framePadding,
  GROUND_BEARING,
  RADIUS_PITCH,
  COUNTRY_PITCH,
  CITY_PITCH,
  PLANET,
  
  type Market,
} from "@/utils/markets";

import {ROUTE_COLOURS, routeFigure, type Route, type RoutePick} from "@/utils/routes";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Feature, FeatureCollection, LineString, Point, Polygon } from "geojson";

// MapLibre needs an http(s) worker URL, and bundlers hand it file:// or a bare path, so the map
// loads with no tiles. Naming the URL fixes it; scripts/sync-maplibre-worker.mjs keeps the served
// copy current.
setWorkerUrl("/maplibre-gl-worker.js");

// Public by necessity, since the browser talks to MapTiler. The protection is the domain
// restriction in MapTiler's dashboard.
const MAPTILER_KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY;

const styleUrl = (key: string) =>
  `https://api.maptiler.com/maps/dataviz-dark/style.json?key=${key}`;

// MapTiler's Countries tileset on the same key, so no extra third party. Its attribution is added
// automatically.
const countriesUrl = (key: string) =>
  `https://api.maptiler.com/tiles/countries/tiles.json?key=${key}`;

// Zoom where city pins hand over to individual cinemas.
const PIN_HANDOVER = 8;

// Below this zoom MapTiler's own labels are hidden. See style.load.
const BASEMAP_LABELS_FROM = 6;

// One pulse of the city glow, in milliseconds.
const PULSE_MS = 2600;

// MapLibre cannot read CSS variables, so the theme is read from the stylesheet once. Colours it
// cannot parse fall back to a literal.
const colour = (value: string, fallback: string) =>
  /^(#|rgb|hsl)/.test(value.trim()) ? value.trim() : fallback;

// No country chosen means show everything.
const inMarket = (cinema: Cinema, market: Market | null) =>
  market === null || cinema.country === market;

// City labels are a dark chip with a border: a nine-patch icon fitted to the text, so corners
// keep their radius at any width. Returns null with no canvas, and MapLibre then draws plain
// text.
function chipImage(fill: string, stroke: string): ImageData | null {
  const size = 48; /* 24 CSS pixels at pixelRatio 2 */
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext("2d");
  if (!ctx || typeof ctx.roundRect !== "function") return null;

  ctx.beginPath();
  ctx.roundRect(1, 1, size - 2, size - 2, 12);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = stroke;
  ctx.stroke();

  return ctx.getImageData(0, 0, size, size);
}

// Country filtering happens here, in the data. inRadius is a property, not a filter, because
// outside cinemas are dimmed rather than removed. No radius means every cinema counts as inside.
function featuresFor(
  cinemas: Cinema[],
  market: Market | null,
  inRadius: Set<number> | null,
  notes: Record<number, string>,
  bands: Record<number, number>,
): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: cinemas
      .filter((cinema) => inMarket(cinema, market))
      .map((cinema) => ({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [cinema.longitude, cinema.latitude],
        },
        properties: {
          id: cinema.id,
          name: cinema.name,
          city: cinema.city,
          screenCount: cinema.screenCount,
          inRadius: inRadius === null || inRadius.has(cinema.id),
          // Pick and from-price for the popup. Only cinemas inside a radius have one.
          note: notes[cinema.id],
          // Price third inside a radius, or -1 for no band.
          band: bands[cinema.id] ?? -1,
        },
      })),
  };
}

// The sphere radius PostGIS uses, so the drawn circle and ST_DWithin's boundary agree.
const EARTH_RADIUS_M = 6_371_008.8;

// The ring as plain coordinates, shared by the drawn polygon and the camera bounds. 96 points,
// each a real destination at a real bearing, so the globe projection bends them correctly.
function ringOf(
  origin: { lat: number; lon: number },
  metres: number,
  steps = 96,
): [number, number][] {
  const lat = (origin.lat * Math.PI) / 180;
  const lon = (origin.lon * Math.PI) / 180;
  const angular = metres / EARTH_RADIUS_M;

  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const bearing = (i / steps) * 2 * Math.PI;

    const pointLat = Math.asin(
      Math.sin(lat) * Math.cos(angular) +
        Math.cos(lat) * Math.sin(angular) * Math.cos(bearing),
    );
    const pointLon =
      lon +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angular) * Math.cos(lat),
        Math.cos(angular) - Math.sin(lat) * Math.sin(pointLat),
      );

    ring.push([(pointLon * 180) / Math.PI, (pointLat * 180) / Math.PI]);
  }
  return ring;
}

// An empty collection when there is no origin, instead of toggling layer visibility, so it cannot
// drift from the data.
function circleFor(
  origin: { lat: number; lon: number } | null,
  metres: number,
): FeatureCollection<Polygon> {
  return {
    type: "FeatureCollection",
    features:
      origin === null
        ? []
        : [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "Polygon",
                coordinates: [ringOf(origin, metres)],
              },
            },
          ],
  };
}

function originFor(
  origin: { lat: number; lon: number } | null,
): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features:
      origin === null
        ? []
        : [
            {
              type: "Feature",
              properties: {},
              geometry: { type: "Point", coordinates: [origin.lon, origin.lat] },
            },
          ],
  };
}

// Label position for a route: the midpoint of a straight line, or the middle vertex of a road.
function middleOf(path: [number, number][]): [number, number] {
  if (path.length === 2) {
    return [(path[0][0] + path[1][0]) / 2, (path[0][1] + path[1][1]) / 2];
  }
  return path[Math.floor(path.length / 2)];
}

// One line and one label point per route. The label is its own point because MapLibre repeats
// line text on every tile piece.
function routesFor(
  origin: { lat: number; lon: number } | null,
  routes: Route[],
): FeatureCollection<LineString | Point> {
  const features: Feature<LineString | Point>[] = [];
  if (origin === null) return { type: "FeatureCollection", features };

  for (const route of routes) {
    const start: [number, number] = [origin.lon, origin.lat];
    const end: [number, number] = [route.cinema.longitude, route.cinema.latitude];

    // The provider snaps both ends to roads, so the real points go on the ends to keep the line
    // joined to the pins.
    const path = route.road ? [start, ...route.road.coordinates, end] : [start, end];

    features.push(
      {
        type: "Feature",
        properties: { kind: route.kind ?? "other" },
        geometry: { type: "LineString", coordinates: path },
      },
      {
        type: "Feature",
        properties: { kind: route.kind ?? "other", label: routeFigure(route) },
        geometry: { type: "Point", coordinates: middleOf(path) },
      },
    );
  }

  return { type: "FeatureCollection", features };
}

// One point per picked cinema, coloured by its first kind, which is how the legend keys it.
function picksFor(
  picks: RoutePick[],
  notes: Record<number, string>,
): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: picks.map(
      (pick): Feature<Point> => ({
        type: "Feature",
        properties: {
          kind: pick.kinds[0],
          label: [pick.cinema.name, notes[pick.cinema.id]].filter(Boolean).join("\n"),
        },
        geometry: {
          type: "Point",
          coordinates: [pick.cinema.longitude, pick.cinema.latitude],
        },
      }),
    ),
  };
}

// One point per city, from the server's 40-row rollup. Replaces clustering, which depends on
// camera position. The position is the server's mean of that city's cinemas.
function citiesFor(rows: CinemaCity[], market: Market | null): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: rows
      .filter((row) => market === null || row.country === market)
      .map((row) => ({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [row.longitude, row.latitude],
        },
        properties: { name: row.city, count: row.cinemaCount },
      })),
  };
}

// The rows the camera should be able to see.
function boundsOf(
  cinemas: Cinema[],
  cityRows: CinemaCity[],
  market: Market | null,
  city: string | null,
): LngLatBounds {
  const bounds = new LngLatBounds();
  for (const cinema of cinemas) {
    if (!inMarket(cinema, market)) continue;
    if (city !== null && cinema.city !== city) continue;
    bounds.extend([cinema.longitude, cinema.latitude]);
  }

  // While a country's cinemas load, frame the city rollup instead of flying out and back in.
  if (bounds.isEmpty()) {
    for (const row of cityRows) {
      if (market !== null && row.country !== market) continue;
      if (city !== null && row.city !== city) continue;
      bounds.extend([row.longitude, row.latitude]);
    }
  }
  return bounds;
}

// What the camera should look at. A record, not positional parameters, so market and city cannot
// be swapped silently. focus says which one the viewer touched last.
type View = {
  market: Market | null;
  city: string | null;
  origin: { lat: number; lon: number } | null;
  radiusMetres: number;
  focus: "selection" | "radius";
};

// The whole camera model. A country frames its cinemas, a city its cinemas, a radius its ring,
// all from the same rows as the list. No maxZoom for a radius, since a ring always has extent.
// With nothing selected the camera shows the planet.
function frameCamera(
  map: MapLibreMap,
  cinemas: Cinema[],
  cityRows: CinemaCity[],
  view: View,
  animate: boolean,
) {
  if (view.focus === "radius" && view.origin !== null) {
    const bounds = new LngLatBounds();
    for (const point of ringOf(view.origin, view.radiusMetres)) {
      bounds.extend(point);
    }

    map.fitBounds(bounds, {
      padding: framePadding(map.getContainer().clientWidth),
      bearing: GROUND_BEARING,
      pitch: RADIUS_PITCH,
      duration: animate ? 2600 : 0,
      animate,
    });
    return;
  }

  const bounds =
    view.market !== null || view.city !== null
      ? boundsOf(cinemas, cityRows, view.market, view.city)
      : null;

  if (bounds && !bounds.isEmpty()) {
    map.fitBounds(bounds, {
      padding: framePadding(map.getContainer().clientWidth),
      // A one-cinema city has zero-size bounds and would zoom in forever, so cap the zoom.
      maxZoom: view.city !== null ? 12 : 7,
      bearing: GROUND_BEARING,
      pitch: view.city !== null ? CITY_PITCH : COUNTRY_PITCH,
      duration: animate ? 2600 : 0,
      animate,
    });
    return;
  }

  if (animate) {
    map.flyTo({ ...PLANET, duration: 2400 });
  } else {
    map.jumpTo(PLANET);
  }
}

// Opens the popup on the far side of the pin from the origin so it does not cover the route.
function anchorAwayFrom(
  map: MapLibreMap,
  origin: { lat: number; lon: number } | null,
  cinema: [number, number],
): "top" | "bottom" | "left" | "right" | undefined {
  if (origin === null) return undefined;

  const from = map.project([origin.lon, origin.lat]);
  const to = map.project(cinema);
  const dx = from.x - to.x;
  const dy = from.y - to.y;

  // Screen y grows downwards, so a negative dy means the origin is above.
  if (Math.abs(dy) > Math.abs(dx)) return dy < 0 ? "top" : "bottom";
  return dx < 0 ? "left" : "right";
}

export function CinemaMap({
  cinemas,
  cityRows,
  market,
  city,
  origin,
  radiusMetres,
  inRadiusIds,
  focus,
  routes,
  picks,
  pinNotes,
  priceBands,
  onPickCity,
  onPickCinema,
}: {
  // Cinemas loaded so far. The build effect must not depend on this, since the map survives it
  // changing.
  cinemas: Cinema[];
  // The 40-row city rollup that draws the planet.
  cityRows: CinemaCity[];
  market: Market | null;
  city: string | null;
  origin: { lat: number; lon: number } | null;
  radiusMetres: number;
  // Computed by the server with ST_DWithin. Recomputing it here could disagree on the boundary.
  // Memoise it in the parent.
  inRadiusIds: number[];
  focus: "selection" | "radius";
  // The route to the clicked cinema: none or one.
  routes: Route[];
  // Cinemas that won a category, drawn in their own colour. Memoise in the parent.
  picks: RoutePick[];
  // Cinema id to the line shown in popups and pick labels, such as Cheapest · from £6.50. Memoise
  // in the parent.
  pinNotes: Record<number, string>;
  // Cinema id to its price third (0 cheapest, 2 dearest). Memoise in the parent.
  priceBands: Record<number, number>;
  onPickCity: (city: string) => void;
  onPickCinema: (cinemaId: number) => void;
}) {
  const router = useRouter();
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const readyRef = useRef(false);
  // Mirrors the map's zoom for the phone slider. Rounded, so a drag does not re-render per pixel.
  const [zoom, setZoom] = useState(2);
  const viewRef = useRef<View>({ market, city, origin, radiusMetres, focus });
  const pickRef = useRef(onPickCity);
  const selectRef = useRef(onPickCinema);
  const routesRef = useRef(routes);
  const cinemasRef = useRef(cinemas);
  const cityRowsRef = useRef(cityRows);
  const picksRef = useRef(picks);
  const notesRef = useRef(pinNotes);
  const bandsRef = useRef(priceBands);

  // Held in refs as well as props because the build effect must not depend on them, or every
  // click would rebuild the map. Declared first so they are current before the map is built.
  useEffect(() => {
    viewRef.current = { market, city, origin, radiusMetres, focus };
    pickRef.current = onPickCity;
    selectRef.current = onPickCinema;
    routesRef.current = routes;
    cinemasRef.current = cinemas;
    cityRowsRef.current = cityRows;
    picksRef.current = picks;
    notesRef.current = pinNotes;
    bandsRef.current = priceBands;
  });
  useEffect(() => {
    if (!MAPTILER_KEY || !holder.current) return;

    const css = getComputedStyle(document.documentElement);
    const accent = colour(css.getPropertyValue("--color-accent"), "#d64545");
    const glow = colour(
      css.getPropertyValue("--color-accent-tint"),
      "rgba(255,122,89,0.14)",
    );
    const surface = colour(css.getPropertyValue("--color-surface"), "#ffffff");
    const ink = colour(css.getPropertyValue("--color-ink"), "#f2eee6");
    // The space around the globe is the page background, so the canvas does not read as a box.
    const space = colour(css.getPropertyValue("--color-bg"), "#0d0e12");
    const horizon = colour(css.getPropertyValue("--color-n400"), "#2c2f3a");
    // Grey country fill, not accent, so the country does not compete with the cinema pins. The
    // accent stays on the outline.
    const lift = colour(css.getPropertyValue("--color-n500"), "#7e8391");

    const countries = countriesUrl(MAPTILER_KEY);

    const map = new MapLibreMap({
      container: holder.current,
      style: styleUrl(MAPTILER_KEY),
      ...PLANET,
      attributionControl: { compact: true },
      // Touch keeps two-finger gestures so a swipe can still scroll the page. On desktop the wheel
      // scrolls the page and the zoom buttons do the zooming.
      cooperativeGestures: window.matchMedia("(pointer: coarse)").matches,
      scrollZoom: false,
      doubleClickZoom: false,
    });

    mapRef.current = map;
    map.on("zoom", () => setZoom(Math.round(map.getZoom() * 10) / 10));

    map.on("style.load", () => {
      map.setProjection({ type: "globe" });

      map.setSky({
        "sky-color": space,
        "horizon-color": horizon,
        "fog-color": space,
        "sky-horizon-blend": 0.6,
        "horizon-fog-blend": 0.5,
        "fog-ground-blend": 0.5,
        "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 1, 0.9, 6, 0],
      });

      // Hide every symbol layer in MapTiler's style at planet view. Their labels show through the
      // country mask and smudge the sphere. Done by type, not id, since their ids can change.
      for (const layer of map.getStyle().layers) {
        if (layer.type !== "symbol") continue;
        map.setLayerZoomRange(
          layer.id,
          Math.max(BASEMAP_LABELS_FROM, layer.minzoom ?? 0),
          layer.maxzoom ?? 24,
        );
      }

      map.addSource("countries", { type: "vector", url: countries });

      map.addLayer({
        id: "country-fill",
        type: "fill",
        source: "countries",
        "source-layer": "administrative",
        maxzoom: 8,
        filter: [
          "all",
          ["==", ["get", "level"], 0],
          ["match", ["get", "iso_a2"], ["GB", "IN"], true, false],
        ],
        paint: {
          "fill-color": lift,
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 3.2, 0.2, 7, 0],
        },
      });

      // The outline is the only accent on the country, because at planet scale a fill is only a
      // few pixels.
      map.addLayer({
        id: "country-outline",
        type: "line",
        source: "countries",
        "source-layer": "administrative",
        maxzoom: 8,
        filter: [
          "all",
          ["==", ["get", "level"], 0],
          ["match", ["get", "iso_a2"], ["GB", "IN"], true, false],
        ],
        paint: {
          "line-color": accent,
          "line-width": ["interpolate", ["linear"], ["zoom"], 1, 1, 6, 1.8],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 3.2, 0.9, 7, 0],
        },
      });

      // A page-background wash that fades in as the basemap brightens, so the hero keeps the
      // site's palette at every altitude. It sits above MapTiler's layers and below the pins.
      map.addLayer({
        id: "basemap-dim",
        type: "background",
        paint: {
          "background-color": space,
          "background-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0, 9, 0.25],
        },
      });
    });

    // The pulse frame id, declared here so cleanup can cancel it whether or not load fired.
    let pulseFrame = 0;

    map.on("load", () => {
           map.addSource("cities", {
        type: "geojson",
        data: citiesFor(cityRowsRef.current, viewRef.current.market),
      });

      map.addSource("cinemas", {
        type: "geojson",
        data: featuresFor(
          cinemasRef.current,
          viewRef.current.market,
          null,
          notesRef.current,
          bandsRef.current,
        ),
      });

      map.addSource("radius", {
        type: "geojson",
        data: circleFor(viewRef.current.origin, viewRef.current.radiusMetres),
      });

      map.addSource("origin", {
        type: "geojson",
        data: originFor(viewRef.current.origin),
      });
      
    map.addSource("routes", {
      type: "geojson",
      data: routesFor(viewRef.current.origin, routesRef.current),
    });

    map.addSource("picks", {
      type: "geojson",
      data: picksFor(picksRef.current, notesRef.current),
    });

      const chip = chipImage("rgba(13, 14, 18, 0.88)", horizon);
      if (chip && !map.hasImage("label-chip")) {
        map.addImage("label-chip", chip, {
          pixelRatio: 2,
          // Only the middle eight pixels stretch, so the corner radius and border stay the same
          // at any label width.
          stretchX: [[20, 28]],
          stretchY: [[20, 28]],
          content: [4, 4, 44, 44],
        });
      }

            // Under the pins: the circle is the question, the cinemas are the answer.
      map.addLayer({
        id: "radius-fill",
        type: "fill",
        source: "radius",
        paint: {
          "fill-color": accent,
          "fill-opacity": 0.07,
        },
      });

      map.addLayer({
        id: "radius-line",
        type: "line",
        source: "radius",
        paint: {
          "line-color": accent,
          "line-width": 1.5,
          "line-opacity": 0.55,
        },
      });
      
        // Above the ring, below the pins. One source holds lines and label points, so each layer
        // filters for its own kind.
    map.addLayer({
      id: "routes-line",
      type: "line",
      source: "routes",
      filter: ["==", ["geometry-type"], "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": [
          "match",
          ["get", "kind"],
          "nearest",
          ROUTE_COLOURS.nearest,
          "cheapest",
          ROUTE_COLOURS.cheapest,
          "furthest",
          ROUTE_COLOURS.furthest,
          ink,
        ],
        "line-width": 3,
        "line-opacity": 0.9,
      },
    });

    map.addLayer({
      id: "routes-label",
      type: "symbol",
      source: "routes",
      filter: ["==", ["geometry-type"], "Point"],
      layout: {
        "text-field": ["get", "label"],
        "text-font": ["Noto Sans Bold", "Open Sans Bold", "Arial Unicode MS Bold"],
        "text-size": 12,
      },
      paint: {
        "text-color": ink,
        "text-halo-color": space,
        "text-halo-width": 1.5,
      },
    });

      // The breathing ring under each city pin, driven from the animation loop because styles
      // have no notion of time.
      map.addLayer({
        id: "city-glow",
        type: "circle",
        source: "cities",
        maxzoom: PIN_HANDOVER,
        paint: {
          "circle-color": accent,
          "circle-radius": 8,
          "circle-opacity": 0.3,
        },
      });

      map.addLayer({
        id: "city-dot",
        type: "circle",
        source: "cities",
        maxzoom: PIN_HANDOVER,
        paint: {
          "circle-color": accent,
          "circle-radius": ["step", ["get", "count"], 5, 4, 7, 12, 9],
          "circle-stroke-width": 5,
          "circle-stroke-color": glow,
        },
      });

      map.addLayer({
        id: "city-label",
        type: "symbol",
        source: "cities",
        maxzoom: PIN_HANDOVER,
        layout: {
          "text-field": ["get", "name"],
          // Must name fonts MapTiler ships glyphs for (Noto Sans), or labels silently never
          // appear.
          "text-font": ["Noto Sans Bold", "Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": 12,
          "icon-image": "label-chip",
          "icon-text-fit": "both",
          "icon-text-fit-padding": [2, 7, 2, 7],
          // MapLibre tries anchors in order and drops a label where none fits, rather than
          // overlapping.
          "text-variable-anchor": ["left", "right", "top", "bottom"],
          "text-radial-offset": 1,
          "text-justify": "auto",
          "text-padding": 4,
        },
        paint: {
          "text-color": ink,
          "text-halo-color": space,
          "text-halo-width": 1,
        },
      });

      // Same handover zoom from the other side, so exactly one of the two layers shows at every
      // zoom. Dimmed, not filtered, when a radius is on: with no radius every feature has inRadius
      // true, so one expression covers both states.
      map.addLayer({
        id: "cinema",
        type: "circle",
        source: "cinemas",
        minzoom: PIN_HANDOVER,
        paint: {
          "circle-color": [
            "match",
            ["get", "band"],
            0,
            "#3fb97c",
            1,
            "#e6c229",
            2,
            "#ee7f3b",
            -1,
            accent,
            "#8a8f98",
          ],
          "circle-radius": 6,
          "circle-stroke-width": 2,
          "circle-stroke-color": surface,
          "circle-opacity": ["case", ["get", "inRadius"], 1, 0.3],
          "circle-stroke-opacity": ["case", ["get", "inRadius"], 1, 0.3],
        },
      });

      // The picks, drawn over their own pin in their own colour. A second source because the
      // camera effect rewrites the cinemas source. Same size as the pin so the click still opens
      // the popup.
      map.addLayer({
        id: "cinema-pick",
        type: "circle",
        source: "picks",
        minzoom: PIN_HANDOVER,
        paint: {
          "circle-color": [
            "match",
            ["get", "kind"],
            "nearest",
            ROUTE_COLOURS.nearest,
            "cheapest",
            ROUTE_COLOURS.cheapest,
            "furthest",
            ROUTE_COLOURS.furthest,
            accent,
          ],
          "circle-radius": 6,
          "circle-stroke-width": 2,
          "circle-stroke-color": surface,
        },
      });

      // Permanent labels on the picks only. Labels on every cinema would clutter the map, and
      // phones have no hover.
      map.addLayer({
        id: "cinema-pick-label",
        type: "symbol",
        source: "picks",
        minzoom: PIN_HANDOVER,
        layout: {
          "text-field": ["get", "label"],
          "text-font": ["Noto Sans Bold", "Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": 12,
          "text-anchor": "top",
          "text-offset": [0, 0.9],
          "text-max-width": 12,
        },
        paint: {
          "text-color": ink,
          "text-halo-color": space,
          "text-halo-width": 1.5,
        },
      });
            // Ink, not accent, since accent means a cinema everywhere else. No pulse because it
            // is not clickable.
      map.addLayer({
        id: "origin-ring",
        type: "circle",
        source: "origin",
        paint: {
          "circle-color": "transparent",
          "circle-radius": 11,
          "circle-stroke-width": 2,
          "circle-stroke-color": ink,
          "circle-stroke-opacity": 0.5,
        },
      });

      map.addLayer({
        id: "origin-dot",
        type: "circle",
        source: "origin",
        paint: {
          "circle-color": ink,
          "circle-radius": 5,
          "circle-stroke-width": 2,
          "circle-stroke-color": space,
        },
      });

      // Sets two paint properties per frame, which forces a repaint. It stops when city pins are
      // off screen and never starts under reduced motion.
      const stillMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (!stillMotion) {
        const pulse = () => {
          if (map.getLayer("city-glow") && map.getZoom() < PIN_HANDOVER) {
            const t = (performance.now() % PULSE_MS) / PULSE_MS;
            map.setPaintProperty("city-glow", "circle-radius", 9 + t * 18);
            map.setPaintProperty("city-glow", "circle-opacity", 0.32 * (1 - t));
          }
          pulseFrame = requestAnimationFrame(pulse);
        };
        pulseFrame = requestAnimationFrame(pulse);
      }

      // Covers choosing a country before the style has loaded. Not animated, since there is
      // nothing to fly from.
      frameCamera(map, cinemasRef.current, cityRowsRef.current, viewRef.current, false);
      readyRef.current = true;
    });

    // A pin reports the pick and moves nothing. The camera is driven from state in one place, so
    // two code paths cannot fight.
    for (const layer of ["city-dot", "city-label"]) {
      map.on("click", layer, (event) => {
        const name = event.features?.[0]?.properties?.name;
        if (typeof name === "string") pickRef.current(name);
      });
    }

    // A popup, not navigation, and no camera move, so the origin and route stay on screen.
    map.on("click", "cinema", (event) => {
      const feature = event.features?.[0];
      if (!feature) return;

      const at = (feature.geometry as Point).coordinates as [number, number];

      // The click also requests a route. The screen decides, since it holds the origin and the
      // fetch.
      selectRef.current(Number(feature.properties?.id));

      new Popup({
        offset: 12,
        closeButton: false,
        anchor: anchorAwayFrom(map, viewRef.current.origin, at),
      })
        .setLngLat(at)
        .setDOMContent(
          popupContent(
            feature.properties as {
              id: number;
              name: string;
              city: string;
              screenCount: number;
              note?: string;
            },
            (href) => router.push(href),
          ),
        )
        .addTo(map);
    });

    for (const layer of ["city-dot", "city-label", "cinema"]) {
      map.on("mouseenter", layer, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layer, () => {
        map.getCanvas().style.cursor = "";
      });
    }

    return () => {
      cancelAnimationFrame(pulseFrame);
      readyRef.current = false;
      mapRef.current = null;
      map.remove();
    };
  }, [router]);

    // Props changed: update the live map in place with new data and one camera move. No
    // essential: true, so reduced-motion users get a jump.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;

    // Null with no origin, so everything reads as inside and nothing dims. An empty Set would dim
    // all.
    const inRadius = origin === null ? null : new Set(inRadiusIds);

    (map.getSource("cities") as GeoJSONSource | undefined)?.setData(
      citiesFor(cityRows, market),
    );
    (map.getSource("cinemas") as GeoJSONSource | undefined)?.setData(
      featuresFor(cinemas, market, inRadius, pinNotes, priceBands),
    );
    (map.getSource("radius") as GeoJSONSource | undefined)?.setData(
      circleFor(origin, radiusMetres),
    );
    (map.getSource("origin") as GeoJSONSource | undefined)?.setData(
      originFor(origin),
    );
      

    frameCamera(map, cinemas, cityRows, { market, city, origin, radiusMetres, focus }, true);
  }, [cinemas, cityRows, market, city, origin, radiusMetres, inRadiusIds, pinNotes, priceBands, focus]);

    // Routes have their own effect so loading one does not re-run the camera move.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;

    (map.getSource("routes") as GeoJSONSource | undefined)?.setData(
      routesFor(origin, routes),
    );
    (map.getSource("picks") as GeoJSONSource | undefined)?.setData(
      picksFor(picks, pinNotes),
    );
  }, [origin, routes, picks, pinNotes]);

  // No key, no map: a clone without a MapTiler account still gets a working page.
  if (!MAPTILER_KEY) return null;

  return (
    <div className={styles.wrap}>
      <div className={styles.map} ref={holder} />
      <div className={styles.zoom}>
        <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>
          −
        </button>
        <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>
          +
        </button>
      </div>

      {/* Phones get a slider instead of the two buttons, which sat on top of the globe. CSS picks
         which of the two shows. */}
      <div className={styles.zoomSlider}>
        <input
          type="range"
          aria-label="Zoom"
          min={0.5}
          max={14}
          step={0.1}
          value={Math.min(14, Math.max(0.5, zoom))}
          onChange={(event) => mapRef.current?.setZoom(Number(event.target.value))}
        />
      </div>
    </div>
  );
}

// Built as DOM, not an HTML string. Cinema names come from OpenStreetMap, so setHTML would be an
// XSS hole. The navigation is passed in so this stays a plain function.
function popupContent(
  cinema: { id: number; name: string; city: string; screenCount: number; note?: string },
  go: (href: string) => void,
): HTMLElement {
  const href = `/cinemas/${cinema.id}`;

  const root = document.createElement("div");
  root.className = styles.popup;

  const name = document.createElement("strong");
  name.textContent = cinema.name;

  const meta = document.createElement("span");
  meta.textContent = `${cinema.city} · ${cinema.screenCount} ${
    cinema.screenCount === 1 ? "screen" : "screens"
  }`;

  // A real href, so middle click and copy link work, with plain clicks handled client-side.
  const link = document.createElement("a");
  link.href = href;
  link.textContent = "See what is on";
  link.addEventListener("click", (event) => {
    event.preventDefault();
    go(href);
  });

  root.append(name, meta);

  // The pick and from-price when inside a radius. Text content again, for the same reason.
  if (cinema.note) {
    const note = document.createElement("span");
    note.textContent = cinema.note;
    root.append(note);
  }

  root.append(link);
  return root;
}
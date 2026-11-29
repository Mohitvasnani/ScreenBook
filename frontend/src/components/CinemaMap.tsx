"use client";

/* No default export in maplibre-gl 6, so everything is named. The Map class is
   exported under two names and MapLibreMap is the one to take: importing it as
   Map would shadow the built-in Map, which this codebase uses for grouping
   rows and seats. */
import { GeoJSONSource, LngLatBounds, MapLibreMap, Popup, setWorkerUrl } from "maplibre-gl";


import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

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


/* MapLibre derives its worker URL from import.meta.url and returns an empty
   string unless that is an http(s) URL. No bundler gives it one: webpack
   substitutes a file:// path, Turbopack a bare module path. An empty URL
   resolves to the current page, so the browser tries to load the HTML
   document as a module worker, fails the MIME check, and the map ends up
   with no worker and no tiles. Naming the URL is the supported way out.
   scripts/sync-maplibre-worker.mjs keeps the served copy in step with the
   installed version. */
setWorkerUrl("/maplibre-gl-worker.js");

/* Public by necessity. The browser is what talks to MapTiler, so this is
   compiled into the page and anyone can read it out of the source. The
   protection is the domain restriction on the key in MapTiler's dashboard,
   not secrecy. */
const MAPTILER_KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY;

const styleUrl = (key: string) =>
  `https://api.maptiler.com/maps/dataviz-dark/style.json?key=${key}`;

/* MapTiler's Countries tileset, on the same key as the tiles, so the country
   highlight adds no third party. Its TileJSON carries its own attribution
   string and MapLibre folds that into the attribution control. */
const countriesUrl = (key: string) =>
  `https://api.maptiler.com/tiles/countries/tiles.json?key=${key}`;

/* The zoom at which city pins hand over to individual cinemas. */
const PIN_HANDOVER = 8;

/* Below this, MapTiler's own labels do not exist. See the sweep in style.load. */
const BASEMAP_LABELS_FROM = 6;

/* One pulse of the city glow, in milliseconds. */
const PULSE_MS = 2600;

/* MapLibre paints into a canvas and cannot resolve CSS variables, so the theme
   is read out of the stylesheet once instead of hardcoded. It parses the
   common colour syntaxes but not every modern function, so anything it would
   choke on is swapped for a literal rather than failing at paint time. */
const colour = (value: string, fallback: string) =>
  /^(#|rgb|hsl)/.test(value.trim()) ? value.trim() : fallback;

/* A null market means no country has been chosen, which is the opening state
   and shows everything. One predicate so that rule is stated once. */
const inMarket = (cinema: Cinema, market: Market | null) =>
  market === null || cinema.country === market;

/* The board draws each city label as a dark chip with a one pixel border.
   MapLibre has no "background" property for a label, but it can fit an icon
   to the text, and an icon can be a nine patch: name the slice of it that is
   allowed to stretch and the corners keep their radius at any width.

   Returns null rather than throwing if the canvas is unavailable. A missing
   icon makes MapLibre skip the icon and draw the text anyway, so the worst
   case is a plain label. */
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

/* The market is filtered out here, in the data, rather than with a layer
   filter, so the sources only ever describe what is being looked at.

   inRadius is a property rather than a filter for the opposite reason. A
   filter would remove the outside cinemas, and the plan asks for them dimmed:
   a cinema you cannot reach in ten minutes is still worth knowing is there.
   A null set means no radius is active, and then every cinema is "inside",
   which is what makes the paint expression below need no second case for the
   no-radius state. */
function featuresFor(
  cinemas: Cinema[],
  market: Market | null,
  inRadius: Set<number> | null,
  notes: Record<number, string>,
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
          /* The pick and the from-price, for the popup. Only cinemas inside a
             radius have one. */
          note: notes[cinema.id],
        },
      })),
  };
}

/* The sphere radius PostGIS uses, so a circle drawn here and ST_DWithin's
   boundary are the same boundary. CinemaQuery passes use_spheroid false for
   the same reason: a ring drawn on one model and a membership test run on
   another disagree by about 0.3 percent, which is five metres at 1.5km, and
   the cinema sitting on the line is exactly the one a viewer will question. */
const EARTH_RADIUS_M = 6_371_008.8;

/* The ring as plain coordinates, because two things need it and they must not
   compute it twice: the polygon that gets drawn, and the bounds the camera
   frames. Same discipline as the rest of this file, where the camera frames
   the same rows the list is built from.

   96 segments. A circle on a globe projection is not a circle on screen, so
   this cannot be a styled div or a screen-space radius: each point is a real
   destination at a real bearing, and the projection bends them as it should. */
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

/* An empty collection when there is no origin, rather than a hidden layer. A
   layer with no features draws nothing, which is one fewer piece of state than
   toggling visibility and cannot get out of step with the data. */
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

/* Where a route's label sits. A straight line has no vertex in the middle,
   so it takes the midpoint. A road path takes its middle vertex, which is
   on the road. */
function middleOf(path: [number, number][]): [number, number] {
  if (path.length === 2) {
    return [(path[0][0] + path[1][0]) / 2, (path[0][1] + path[1][1]) / 2];
  }
  return path[Math.floor(path.length / 2)];
}

/* One line and one label point per route. The label is its own point rather
   than text along the line, because a GeoJSON line is cut at tile edges and
   MapLibre then repeats the text on every piece. */
function routesFor(
  origin: { lat: number; lon: number } | null,
  routes: Route[],
): FeatureCollection<LineString | Point> {
  const features: Feature<LineString | Point>[] = [];
  if (origin === null) return { type: "FeatureCollection", features };

  for (const route of routes) {
    const start: [number, number] = [origin.lon, origin.lat];
    const end: [number, number] = [route.cinema.longitude, route.cinema.latitude];

    /* The provider snaps both ends to the nearest road, so the real points
       go on the ends to keep the line joined to the pins. */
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

/* One point per picked cinema, carrying the kind that colours it and the label
   drawn beside it. A cinema that wins two categories is one point, coloured by
   its first kind, which is also how the legend keys it. */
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

/* One point per city, from the server's rollup of 40 rows.

   This replaces MapLibre's clustering, which grouped by pixel distance: a
   grouping that changes when the camera moves and means nothing on its own.
   A city is a grouping that exists in the world, it is what the list below is
   grouped by, and it is the thing a viewer wants to click.

   The position is the server's mean of that city's cinemas. The browser used
   to compute it from every cinema, which is why it needed every cinema before
   it could draw the planet. */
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

/* The rows the camera should be able to see. */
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

  /* A country's cinemas load when it is chosen, so for a moment the camera has
     a selection and no cinemas to frame. The city rollup is already here and
     frames the same places a little more loosely, which beats flying out to
     the planet and back in. */
  if (bounds.isEmpty()) {
    for (const row of cityRows) {
      if (market !== null && row.country !== market) continue;
      if (city !== null && row.city !== city) continue;
      bounds.extend([row.longitude, row.latitude]);
    }
  }
  return bounds;
}

/* What the camera is being asked to look at. A record rather than six
   positional parameters, for the reason ScreeningFacts exists: four of these
   describe the selection and two of them are nullable, and a caller that
   transposed market and city would compile perfectly well.

   focus is the only field that is not data. It says which of the two things
   the viewer touched most recently, because props alone cannot say whether a
   city was chosen before or after a radius, and the camera has to frame the
   last question rather than a fixed winner. */
type View = {
  market: Market | null;
  city: string | null;
  origin: { lat: number; lon: number } | null;
  radiusMetres: number;
  focus: "selection" | "radius";
};

/* The whole camera model, in one function, called from two places: once when
   the map first loads and once whenever the view changes.

   Frame what was asked about. A country frames that country's cinemas, a city
   frames that city's, a radius frames its own ring. All three come out of the
   same numbers the panel below is built from, so the globe and the list cannot
   disagree about where anything is, and none of them has a zoom number in it
   that someone tuned by eye.

   The radius needs no maxZoom, unlike a city. A city with one cinema has
   bounds of zero size and fits at infinite zoom; a circle always has extent,
   so fitBounds already has something to fit.

   Nothing selected is the only fixed camera: a planet, turned on its axis,
   framing nothing in particular because nothing has been asked yet. */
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
      /* A city with one cinema has bounds of zero size, which fits at
         infinite zoom. A country never wants to be closer than this. */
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

/* Opens the popup on the far side of the pin from the origin, so it does not
   cover the route. anchor is the popup edge that touches the pin. With no
   origin there is no route, and MapLibre chooses for itself. */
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

  /* Screen y grows downwards, so a negative dy means the origin is above. */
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
  onPickCity,
  onPickCinema,
}: {
  /* The cinemas loaded so far, which is the chosen country's and nothing
     before one is chosen. The map must survive this array changing, so the
     build effect below does not depend on it. */
  cinemas: Cinema[];
  /* The 40-row rollup. It draws the planet, so the planet needs no cinemas. */
  cityRows: CinemaCity[];
  market: Market | null;
  city: string | null;
  origin: { lat: number; lon: number } | null;
  radiusMetres: number;
  /* The server decided this, not the map. It ran ST_DWithin against a GiST
     index; recomputing the same membership in the browser would be a second
     opinion that can disagree with the list on the boundary. Memoise it in
     the parent, or the update effect below runs on every render. */
  inRadiusIds: number[];
  focus: "selection" | "radius";
  /* The route to the cinema the viewer clicked: none, or one. */
  routes: Route[];
  /* The cinemas that won a category in the radius result, drawn in their own
     colour. Memoise it in the parent. */
  picks: RoutePick[];
  /* Cinema id to the line the popup and the pick labels show, such as
     "Cheapest · from £6.50". Memoise it in the parent too. */
  pinNotes: Record<number, string>;
  onPickCity: (city: string) => void;
  onPickCinema: (cinemaId: number) => void;
}) {
  const router = useRouter();
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const readyRef = useRef(false);
  const viewRef = useRef<View>({ market, city, origin, radiusMetres, focus });
  const pickRef = useRef(onPickCity);
  const selectRef = useRef(onPickCinema);
  const routesRef = useRef(routes);
  const cinemasRef = useRef(cinemas);
  const cityRowsRef = useRef(cityRows);
  const picksRef = useRef(picks);
  const notesRef = useRef(pinNotes);

  /* Declared first so it runs first: effects fire in declaration order, so
     these are current before the map is built.

     Held in a ref as well as props because the effect that builds the map must
     not list them as dependencies. A dependency there means a new canvas, new
     tiles and a new everything on every click, to move a camera. The callback
     needs the same treatment for the opposite reason: handlers registered
     once would otherwise close over the first render's copy of it. */
  useEffect(() => {
    viewRef.current = { market, city, origin, radiusMetres, focus };
    pickRef.current = onPickCity;
    selectRef.current = onPickCinema;
    routesRef.current = routes;
    cinemasRef.current = cinemas;
    cityRowsRef.current = cityRows;
    picksRef.current = picks;
    notesRef.current = pinNotes;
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
    /* Space being the page background is what stops the canvas reading as a
       box. The horizon is the only light in the picture. */
    const space = colour(css.getPropertyValue("--color-bg"), "#0d0e12");
    const horizon = colour(css.getPropertyValue("--color-n400"), "#2c2f3a");
    /* The country lift is grey, not accent. Two oranges on one screen means
       the country competes with its own cinemas, and the data wins that
       argument every time: the pins are what you are looking for, the country
       is only where they are. The accent survives on the outline alone. */
    const lift = colour(css.getPropertyValue("--color-n500"), "#7e8391");

    const countries = countriesUrl(MAPTILER_KEY);

    const map = new MapLibreMap({
      container: holder.current,
      style: styleUrl(MAPTILER_KEY),
      ...PLANET,
      attributionControl: { compact: true },
      /* The map fills a hero the page scrolls past, so the wheel belongs to
         the page: zoom needs ctrl, and touch needs two fingers. Dragging still
         spins the planet, which is the one gesture this hero wants. */
      cooperativeGestures: true,
      doubleClickZoom: false,
    });

    mapRef.current = map;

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

      /* Every label in MapTiler's style, pushed out of the planet view.

         The country mask covers the land under them but a label is drawn on
         top of the fill, so ARCTIC OCEAN and ASIA came through at a tenth
         strength and smudged the sphere. Raising the mask to full opacity
         would have hidden the continents with them and flattened the globe
         into a disc.

         Done by type rather than by name: this is MapTiler's style, their
         layer ids are theirs to rename, and "every symbol layer" is a claim
         that stays true across their releases. It runs in style.load, so the
         only layers in the style are theirs. */
      for (const layer of map.getStyle().layers) {
        if (layer.type !== "symbol") continue;
        map.setLayerZoomRange(
          layer.id,
          Math.max(BASEMAP_LABELS_FROM, layer.minzoom ?? 0),
          layer.maxzoom ?? 24,
        );
      }

      map.addSource("countries", { type: "vector", url: countries });

      /* The highlight is not drawn, it is revealed. Everything that is not one
         of the two markets is covered by a wash of the page background, and
         the wash fades out on the way down.

         level 0 is the country itself. Without that filter this paints every
         state and district on top of its own country. */
      map.addLayer({
        id: "country-mask",
        type: "fill",
        source: "countries",
        "source-layer": "administrative",
        maxzoom: 8,
        filter: [
          "all",
          ["==", ["get", "level"], 0],
          ["match", ["get", "iso_a2"], ["GB", "IN"], false, true],
        ],
        paint: {
          "fill-color": space,
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 3.2, 0.88, 6.5, 0],
        },
      });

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

      /* The outline is what makes Britain legible, and now it is the only
         accent on the country: at planet scale the island is a few pixels
         across and a grey fill of it is nothing, so the stroke is what says
         there is a country there. */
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

      /* A wash of the page background that arrives as the basemap brightens.

         dataviz-dark is nearly black at planet scale and pale grey at street
         scale, which is correct for a map and wrong for a hero. This is the
         inverse of the country mask: that one fades out on the way down, this
         one fades in, so the hero stays in the site's palette at every
         altitude. A background layer covers the viewport rather than any
         geometry, and it sits above MapTiler's layers and below the pins that
         load adds afterwards. */
      map.addLayer({
        id: "basemap-dim",
        type: "background",
        paint: {
          "background-color": space,
          "background-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0, 9, 0.55],
        },
      });
    });

    /* The pulse, cancelled on teardown. Declared out here so the cleanup
       below can reach it whether or not load ever fired. */
    let pulseFrame = 0;

    map.on("load", () => {
           map.addSource("cities", {
        type: "geojson",
        data: citiesFor(cityRowsRef.current, viewRef.current.market),
      });

      map.addSource("cinemas", {
        type: "geojson",
        data: featuresFor(cinemasRef.current, viewRef.current.market, null, notesRef.current),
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
          /* Only the middle eight pixels of each axis stretch, so the corner
             radius and the border are identical on Agra and on
             Visakhapatnam. content is the box the text is fitted into. */
          stretchX: [[20, 28]],
          stretchY: [[20, 28]],
          content: [4, 4, 44, 44],
        });
      }

            /* Under the pins, deliberately. The circle is the question and the
         cinemas are the answer, so it must not sit on top of them. */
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
      
        /* Above the ring, under the pins. The line is how you get there and the
       pin is where. The source holds lines and label points together, so each
       layer filters for its own kind. */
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

      /* The breathing ring under each city pin. Its radius and opacity are
         driven from the animation loop below rather than from an expression,
         because the style spec has no notion of time. */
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
          /* Must name fonts the style actually ships glyphs for. MapTiler
             carries the Noto Sans family; a name it does not have fails
             quietly and the labels simply never appear. */
          "text-font": ["Noto Sans Bold", "Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": 12,
          "icon-image": "label-chip",
          "icon-text-fit": "both",
          "icon-text-fit-padding": [2, 7, 2, 7],
          /* MapLibre tries these anchors in order and drops a label where
             none fits rather than overlapping one. Labels that collide are
             the whole difference between thirty cities looking designed and
             looking broken. */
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

      /* The same handover zoom from the other side, so there is exactly one
         answer at every zoom level and no band where both or neither show. */
            /* The same handover zoom from the other side, so there is exactly one
         answer at every zoom level and no band where both or neither show.

         Dimmed rather than filtered when a radius is active. With no radius
         every feature carries inRadius true, so this one expression covers
         both states and there is no "is a radius on" condition anywhere in
         the style. */
      map.addLayer({
        id: "cinema",
        type: "circle",
        source: "cinemas",
        minzoom: PIN_HANDOVER,
        paint: {
          "circle-color": accent,
          "circle-radius": 6,
          "circle-stroke-width": 2,
          "circle-stroke-color": surface,
          "circle-opacity": ["case", ["get", "inRadius"], 1, 0.3],
          "circle-stroke-opacity": ["case", ["get", "inRadius"], 1, 0.3],
        },
      });

      /* The picks, drawn over their own pin in a colour of their own. A second
         source rather than a property on "cinemas", because that source is
         rewritten by the camera effect and these change when a radius result
         arrives. Same radius and stroke as the pin under it, so the click area
         is the same and the popup still opens. */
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

      /* A permanent label on the picks, and only the picks. Three labels never
         clutter the map, and a label on every cinema in a 15 km radius would,
         and there is no hover on a phone. Every other cinema gets the same
         information in its popup. */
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
            /* Ink, not accent. Accent means "a cinema" everywhere else on this map,
         and the one thing on screen that is not a cinema should not borrow its
         colour. No pulse either: the city pins pulse to invite a click and
         this is not clickable. */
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

      /* Each frame sets two paint properties, which forces a repaint, which
         is the point. Two things keep that honest: it stops entirely once the
         city pins are not on screen, and it never starts for a viewer whose
         system asks for reduced motion. An animation nobody can see is just a
         drain on a laptop battery. */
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

      /* Covers the race where the viewer picks a country before the style has
         finished loading. Not animated: the map has only just appeared and
         there is nothing to fly from. */
      frameCamera(map, cinemasRef.current, cityRowsRef.current, viewRef.current, false);
      readyRef.current = true;
    });

    /* A pin reports the pick and moves nothing. The camera is driven by state
       in one place, so a city chosen on the globe and a city chosen from a
       chip take exactly the same path. Two code paths flying one camera is
       how you get a map that fights itself. */
    for (const layer of ["city-dot", "city-label"]) {
      map.on("click", layer, (event) => {
        const name = event.features?.[0]?.properties?.name;
        if (typeof name === "string") pickRef.current(name);
      });
    }

    /* A popup, not a navigation, and no camera move. On a map, a click that
       leaves the page feels like a trap, so the cinema gets named and the
       viewer decides. Zooming on the same click would push the origin and the
       route off screen just as they are asked for. */
    map.on("click", "cinema", (event) => {
      const feature = event.features?.[0];
      if (!feature) return;

      const at = (feature.geometry as Point).coordinates as [number, number];

      /* The click is also the request for a route. The screen decides what to
         do with it, since it holds the origin and the fetch. */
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

    /* Props changed, so the live map is updated in place: new data into the
     existing sources, and one camera move. Nothing is rebuilt.

     No essential: true on any camera call. A viewer who has asked their
     system for reduced motion gets a jump instead of a journey, which
     MapLibre does on its own as long as the animation is not declared
     essential. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;

    /* Null when there is no origin, so every cinema reads as inside and the
       dim never applies. An empty Set would dim all of them. */
    const inRadius = origin === null ? null : new Set(inRadiusIds);

    (map.getSource("cities") as GeoJSONSource | undefined)?.setData(
      citiesFor(cityRows, market),
    );
    (map.getSource("cinemas") as GeoJSONSource | undefined)?.setData(
      featuresFor(cinemas, market, inRadius, pinNotes),
    );
    (map.getSource("radius") as GeoJSONSource | undefined)?.setData(
      circleFor(origin, radiusMetres),
    );
    (map.getSource("origin") as GeoJSONSource | undefined)?.setData(
      originFor(origin),
    );
      

    frameCamera(map, cinemas, cityRows, { market, city, origin, radiusMetres, focus }, true);
  }, [cinemas, cityRows, market, city, origin, radiusMetres, inRadiusIds, pinNotes, focus]);

    /* Routes get their own effect, so loading a road route does not re-run
     the camera move above. */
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

  /* No key, no map, and the page is untouched. Someone cloning this repo with
     no MapTiler account gets a working hero rather than a broken one. */
  if (!MAPTILER_KEY) return null;

  /* A layer, not a section. */
  return <div className={styles.map} ref={holder} />;
}

/* Built as DOM rather than an HTML string. Cinema names come from
   OpenStreetMap, which is user-contributed, and setHTML on user-contributed
   text is the entire XSS story in one line. textContent cannot be anything but
   text.

   The navigation is passed in rather than the router, so this stays a plain
   function with no hook rules attached to it. */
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

  /* A real href, so middle click and copy-link still behave, with the plain
     click intercepted for a client-side route. A span with an onClick would
     have neither. */
  const link = document.createElement("a");
  link.href = href;
  link.textContent = "See what is on";
  link.addEventListener("click", (event) => {
    event.preventDefault();
    go(href);
  });

  root.append(name, meta);

  /* The pick and the from-price, when the cinema is inside a radius. Text
     content again, for the same reason as the name. */
  if (cinema.note) {
    const note = document.createElement("span");
    note.textContent = cinema.note;
    root.append(note);
  }

  root.append(link);
  return root;
}
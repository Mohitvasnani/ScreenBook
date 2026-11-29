import { useEffect, useState } from "react";

import { api } from "@/services/apiClient";
import type { CinemaRoute } from "@/types/api";

type Point = { lat: number; lon: number };

/* Lives as long as the tab. The server rounds the origin to about 110 m, so
   the key rounds the same way and a repeat click costs nothing. */
const cache = new Map<string, CinemaRoute>();

function keyOf(cinemaId: number, lat: number, lon: number): string {
  return `${cinemaId}:${lat.toFixed(3)}:${lon.toFixed(3)}`;
}

/* The road route to one cinema, fetched when there is both a cinema and an
   origin. Selecting is the request: there is no button, and a route already in
   the cache is used straight away without a call.

   attempt changes on every click, including a click on the same cinema, so a
   failure is retried by clicking again. A failure is never cached, for the
   reason the server never caches one: it would keep the feature broken after
   the provider recovered.

   The outcome is held together with the attempt it belongs to, the way useApi
   holds results with their key, so moving to another cinema never briefly
   shows the last one's failure. */
export function useRoadRoute(cinemaId: number | null, origin: Point | null, attempt: number) {
  const lat = origin?.lat ?? null;
  const lon = origin?.lon ?? null;

  const roadKey =
    cinemaId === null || lat === null || lon === null ? null : keyOf(cinemaId, lat, lon);
  const attemptKey = roadKey === null ? null : `${roadKey}#${attempt}`;

  const [outcome, setOutcome] = useState<{ key: string; failed: boolean } | null>(null);

  useEffect(() => {
    if (roadKey === null || attemptKey === null || cinemaId === null) return;
    if (lat === null || lon === null || cache.has(roadKey)) return;

    let cancelled = false;

    api.cinemaRoute(cinemaId, lat, lon).then(
      (road) => {
        cache.set(roadKey, road);
        if (!cancelled) setOutcome({ key: attemptKey, failed: false });
      },
      () => {
        if (!cancelled) setOutcome({ key: attemptKey, failed: true });
      },
    );

    return () => {
      cancelled = true;
    };
  }, [roadKey, attemptKey, cinemaId, lat, lon]);

  const road = roadKey === null ? undefined : cache.get(roadKey);
  const failed =
    road === undefined && attemptKey !== null && outcome?.key === attemptKey && outcome.failed;

  return {
    road,
    failed,
    loading: roadKey !== null && road === undefined && !failed,
  };
}

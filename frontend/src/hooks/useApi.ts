"use client";

import { useEffect, useState } from "react";

import type { ApiError } from "@/services/problemDetails";

type Loaded<T> = {
  key: string;
  nonce: number;
  data: T | null;
  error: ApiError | Error | null;
};

/* Fetch on mount, and again when `key` changes.

   The result is stored together with the key it belongs to, and "loading" means
   what's held doesn't match what's being asked for. That avoids resetting state
   inside the effect, which costs an extra render pass, and it means changing
   key never briefly shows the previous screen's data. */
export function useApi<T>(fn: () => Promise<T>, key: string) {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  const [nonce, setNonce] = useState(0);
  const cacheKey = `${key}#${nonce}`;

  useEffect(() => {
    let cancelled = false;

    fn()
      .then((data) => {
        if (!cancelled) setLoaded({ key, nonce, data, error: null });
      })
      .catch((error: Error) => {
        if (!cancelled) setLoaded({ key, nonce, data: null, error });
      });

    return () => {
      cancelled = true;
    };
    // fn is a new closure every render; cacheKey is the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  const fresh = loaded?.key === key && loaded.nonce === nonce ? loaded : null;

  /* The last result for this key, whichever reload it came from. During a
     reload `data` is null, which is right for a screen that must not show
     stale numbers, and wrong for one that only wants to refresh in place:
     a select that empties and refills on every reload flickers. Those read
     `latest`. A different key never shows up here, so a showtime's seats
     can never be shown for another showtime. */
  const sameKey = loaded?.key === key ? loaded : null;

  return {
    data: fresh?.data ?? null,
    latest: sameKey?.data ?? null,
    error: fresh?.error ?? null,
    loading: fresh === null,
    reload: () => setNonce((n) => n + 1),
  };
}
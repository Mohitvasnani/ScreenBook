"use client";

import { useEffect, useState } from "react";

import type { ApiError } from "@/services/problemDetails";

type Loaded<T> = {
  key: string;
  nonce: number;
  data: T | null;
  error: ApiError | Error | null;
};

// Fetch on mount and again when key changes. The result is stored with its key, and loading means
// what is held does not match what is asked for. That avoids resetting state in the effect and
// never shows the previous screen's data.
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

  // The last result for this key, from any reload. During a reload data is null, right for a
  // screen that must not show stale numbers but wrong for a select that would flicker. Those read
  // latest. A different key never shows up here.
  const sameKey = loaded?.key === key ? loaded : null;

  return {
    data: fresh?.data ?? null,
    latest: sameKey?.data ?? null,
    error: fresh?.error ?? null,
    loading: fresh === null,
    reload: () => setNonce((n) => n + 1),
  };
}
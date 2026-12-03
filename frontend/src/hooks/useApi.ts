"use client";

import { useEffect, useState } from "react";

import { ApiError } from "@/services/problemDetails";

type Loaded<T> = {
  key: string;
  nonce: number;
  data: T | null;
  error: ApiError | Error | null;
};

// A sleeping free-tier API answers 502 to 504 from the proxy, or drops the connection, until it has
// booted. Those are worth retrying quietly. Any other error is real and shown straight away.
const RETRY_MS = 4000;
const MAX_RETRIES = 75; // about five minutes, longer than a cold start

function isTransient(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 502 && error.status <= 504;
  // fetch rejects with a TypeError when the network or the host is unreachable.
  return error instanceof TypeError;
}

// Fetch on mount and again when key changes. The result is stored with its key, and loading means
// what is held does not match what is asked for. That avoids resetting state in the effect and
// never shows the previous screen's data.
export function useApi<T>(fn: () => Promise<T>, key: string) {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  const [nonce, setNonce] = useState(0);
  const cacheKey = `${key}#${nonce}`;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;

    const run = () => {
      fn()
        .then((data) => {
          if (!cancelled) setLoaded({ key, nonce, data, error: null });
        })
        .catch((error: Error) => {
          if (cancelled) return;
          // Stay in the loading state while retrying, so the screen shows its skeleton and the
          // wake notice explains the wait, instead of an error that needs a manual refresh.
          if (isTransient(error) && retries < MAX_RETRIES) {
            retries += 1;
            timer = setTimeout(run, RETRY_MS);
            return;
          }
          setLoaded({ key, nonce, data: null, error });
        });
    };
    run();

    return () => {
      cancelled = true;
      clearTimeout(timer);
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

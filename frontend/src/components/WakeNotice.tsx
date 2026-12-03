"use client";

import { useEffect, useState } from "react";

import styles from "@/css/WakeNotice.module.css";
import { IS_MOCK } from "@/services/apiConfig";
import { api } from "@/services/apiClient";
import { ApiError } from "@/services/problemDetails";
import { mmss } from "@/utils/format";

// The API is on a free tier that sleeps after 15 idle minutes, and a cold start (JVM boot, then
// migrations) takes minutes, not seconds. Until it answers, every page would look empty or
// broken, so this says what is happening and how long it can take.
//
// Silent for the first SHOW_AFTER_MS: a warm API answers well inside that and nobody needs a
// banner for it.
const SHOW_AFTER_MS = 3000;
const RETRY_MS = 4000;

type Phase = "checking" | "waking" | "ready";

// A reply of any kind means Spring is up, including a 4xx. 502 to 504 are the proxy giving up
// on a service that is still booting, so those and network errors mean keep waiting.
function isAwake(error: unknown): boolean {
  return error instanceof ApiError && (error.status < 502 || error.status > 504);
}

export function WakeNotice() {
  // IS_MOCK is substituted at build time. Mock mode has no server to wake, and the early return
  // sits outside the hooks, in a wrapper, so the hook order never changes between renders.
  if (IS_MOCK) return null;
  return <WakeWatcher />;
}

function WakeWatcher() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [attempt, setAttempt] = useState(0);
  // Both read the clock in lazy initialisers, since reading it during render is not idempotent.
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const showTimer = setTimeout(() => {
      setPhase((current) => (current === "checking" ? "waking" : current));
    }, SHOW_AFTER_MS);
    const tick = setInterval(() => setNow(Date.now()), 500);

    async function probe() {
      try {
        await api.wake();
      } catch (error) {
        if (!isAwake(error)) {
          if (!cancelled) retryTimer = setTimeout(probe, RETRY_MS);
          return;
        }
      }
      clearInterval(tick);
      if (!cancelled) setPhase("ready");
    }
    void probe();

    return () => {
      cancelled = true;
      clearTimeout(showTimer);
      clearTimeout(retryTimer);
      clearInterval(tick);
    };
  }, [attempt]);

  // Rendering null is what removes the notice, for both "checking" and "ready".
  if (phase !== "waking") return null;

  const elapsed = Math.floor((now - startedAt) / 1000);

  return (
    <div className={styles.toast} role="status" aria-live="polite">
      <span aria-hidden className={styles.pulse} />
      <div className={styles.body}>
        <strong className={styles.lead}>Waking the server</strong>
        <p className={styles.rest}>
          It runs on a free tier that sleeps when idle, so the first load can take 2 to 3 minutes.
          The page loads by itself when it is ready.
        </p>
        <div className={styles.footer}>
          <span className={`${styles.clock} tnum`}>{mmss(elapsed)}</span>
          <button
            type="button"
            className={styles.retry}
            onClick={() => {
              setStartedAt(Date.now());
              setPhase("waking");
              setAttempt((a) => a + 1);
            }}
          >
            Check again
          </button>
        </div>
      </div>
    </div>
  );
}

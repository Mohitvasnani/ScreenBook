"use client";

import { useEffect, useState, type ReactNode } from "react";

import styles from "@/css/MockProvider.module.css";
import { IS_MOCK } from "@/services/apiConfig";

// Holds rendering until the worker is listening, or the first request can fire before
// interception is active and look like a flaky network. In live mode children render at once and
// the msw chunk is never downloaded.
export function MockProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!IS_MOCK);

  useEffect(() => {
    if (!IS_MOCK) return;

    let cancelled = false;

    void (async () => {
      // msw maps ./browser to null outside a browser, and Next compiles client components for the
      // server too, which still has to resolve the import. import.meta.env.SSR is substituted at
      // build time, so the branch leaves the server bundle. Turbopack-specific and load-bearing:
      // webpack does not define import.meta.env.
      if (import.meta.env.SSR) return;

      const { startWorker } = await import("@/mocks/browser");
      await startWorker();
      if (!cancelled) setReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (!ready) {
    return <div className={styles.pending}>Starting demo mode...</div>;
  }

  return <>{children}</>;
}

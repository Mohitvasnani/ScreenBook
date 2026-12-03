"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { useAuth } from "@/components/AuthProvider";
import styles from "@/css/AccountScreen.module.css";
import { AUTH_ENABLED } from "@/services/apiConfig";

// Wraps a screen that has nothing to show a guest. A client component, not Next middleware, which
// could only see that a cookie exists, not that it is valid, since the signing secret never
// leaves Spring. So this is a UX device: it stops requests that are certain to 401. The real
// protection is requestMatchers("/api/me/**").authenticated() on the server.
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!AUTH_ENABLED) return;
    // Not known yet is not signed out. Redirecting before the startup check lands would bounce
    // everyone, including valid sessions.
    if (!ready || user) return;

    router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [ready, user, pathname, router]);

  if (!AUTH_ENABLED) {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>Not available in demo mode</h1>
        <p className={styles.lede}>
          There are no accounts here, so there is nothing for this page to show. Sending you to a
          sign-in form that also does not work would be worse.
        </p>
        <Link href="/" className={styles.back}>
          ← All showtimes
        </Link>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className={styles.page}>
        <div className={styles.skeleton} />
      </div>
    );
  }

  // The redirect is in flight. Rendering children would start requests as a guest and collect a
  // 401 each.
  if (!user) return null;

  return <>{children}</>;
}

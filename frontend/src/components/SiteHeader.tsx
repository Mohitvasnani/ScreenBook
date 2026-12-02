"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import styles from "@/css/SiteHeader.module.css";
import { AUTH_ENABLED, IS_MOCK } from "@/services/apiConfig";

// Wordmark, mode badge and nav. Sticky, so the demo-or-live badge stays visible while you decide
// about money. ModeBanner sits above in app/layout.tsx, so it scrolls away and only the bar
// stays.
export function SiteHeader() {
  const pathname = usePathname();
  const onRace = pathname.startsWith("/race");
  // No way in from the way in: signing in from /login would set ?next=/login and land back on the
  // form.
  const onAuthPage = pathname === "/login" || pathname === "/signup";

  const { user, ready, logOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    // passive: true, since this listener never calls preventDefault and reads only
    // window.scrollY.
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // The header's height changes when it shrinks on scroll and wraps on a phone. Published as a
  // CSS variable so other sticky bars can sit under it.
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = header.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty(
        "--header-height",
        `${element.offsetHeight}px`,
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  async function signOut() {
    setSigningOut(true);
    try {
      await logOut();
      // No navigation on purpose: logging out of the showtimes list leaves you there. Whether the
      // page is still viewable is the route guard's question.
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header ref={header} className={`${styles.header} ${scrolled ? styles.scrolled : ""}`}>
      <div className={styles.bar}>
        <Link href="/" className={styles.wordmark}>
          Screen<span className={styles.wordmarkAccent}>Book</span>
        </Link>

        <span className={IS_MOCK ? styles.badgeDemo : styles.badgeLive}>
          <span aria-hidden className={styles.badgeDot} />
          {IS_MOCK ? "DEMO" : "LIVE"}
        </span>

        <nav aria-label="Main" className={styles.nav}>
          <Link href="/" className={onRace ? styles.navLink : styles.navLinkActive}>
            Cinemas
          </Link>
          <Link href="/race" className={onRace ? styles.navLinkActive : styles.navLink}>
            <svg
              aria-hidden
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3" />
            </svg>
            Race demo
          </Link>
        </nav>

        {/* Nothing in mock mode: there is no session, so a Sign in link would lead to a screen
           saying it does not work here. */}
        {AUTH_ENABLED && (
          <div className={styles.account}>
            {/* Nothing until the startup check settles. Before it, user is null for everyone,
               and a guess would show Sign in to people already signed in. */}
            {!ready ? null : user ? (
              <>
                <Link href="/account" className={styles.accountName}>
                  {user.displayName}
                </Link>
                <button
                  type="button"
                  className={styles.logOut}
                  onClick={signOut}
                  disabled={signingOut}
                >
                  {signingOut ? "Signing out..." : "Log out"}
                </button>
              </>
            ) : onAuthPage ? null : (
              <Link
                href={`/login?next=${encodeURIComponent(pathname)}`}
                className={styles.signIn}
              >
                Sign in
              </Link>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
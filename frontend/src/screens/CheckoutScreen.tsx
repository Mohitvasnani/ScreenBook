"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { HoldCountdown } from "@/components/HoldCountdown";
import { PriceBreakdown } from "@/components/PriceBreakdown";
import styles from "@/css/CheckoutScreen.module.css";
import { useApi } from "@/hooks/useApi";
import { api } from "@/services/apiClient";
import { ApiError } from "@/services/problemDetails";
import { clockTime, dayAndTime, money, seatNames } from "@/utils/format";

export function CheckoutScreen() {
  const router = useRouter();
  const holdId = String(useParams().holdId);
  const { user } = useAuth();

  // One key per set of inputs, reused for every Confirm press with the same ones, so a retry
  // carries the same key as the attempt it retries. Keyed on the email too, because the server's
  // request hash covers holdId, account and email: after a typo fix the old key would come back
  // as reuse. A ref, since it is never rendered.
  const keyRef = useRef<{ id: string; key: string } | null>(null);
  function keyFor(address: string): string {
    const id = `${holdId}|${address}`;
    if (keyRef.current?.id !== id) {
      keyRef.current = { id, key: crypto.randomUUID() };
    }
    return keyRef.current.key;
  }

  const [email, setEmail] = useState("");
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const holdQuery = useApi(() => api.getHold(holdId), `hold:${holdId}`);
  const hold = holdQuery.data;

  // Conditional, because the hold loads first and its showtimeId is what this asks for. useApi
  // refetches when the key changes.
  const showtimeQuery = useApi(
    () => (hold ? api.getShowtime(hold.showtimeId) : Promise.resolve(null)),
    `checkout-showtime:${hold?.showtimeId ?? "none"}`,
  );
  const showtime = showtimeQuery.data;

  // Names and plurals come from the hold, since it can cover one seat or six.
  const seatList = hold ? seatNames(hold.seats) : "";
  const count = hold?.seats.length ?? 0;
  const noun = count === 1 ? "seat" : "seats";
  const verb = count === 1 ? "is" : "are";

  // Expired because the timer ran out, or because the hold was already past it on load.
  const isOver = expired || hold?.status === "EXPIRED";

  // Seats go back when the page is left, so pressing back does not lock you out for five minutes.
  // A courtesy: the server's expiry is the guarantee. settled means the hold has its own outcome.
  // The release waits a tick so Strict Mode's mount, unmount, mount does not release it.
  const settledRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      setTimeout(() => {
        if (mountedRef.current || settledRef.current) return;
        api.releaseHold(holdId).catch(() => {});
      }, 0);
    };
  }, [holdId]);

  async function confirm() {
    setBusy(true);
    setProblem(null);
    try {
      // Nothing sent when signed in. The account already holds the address, and a copy on the
      // booking would go stale.
      const address = user ? "" : email.trim().toLowerCase();

      const booking = await api.createBooking(
        holdId,
        keyFor(address),
        address || undefined,
      );
            settledRef.current = true;
      router.push(`/bookings/${booking.bookingReference}`);
    } catch (err) {
      if (err instanceof ApiError && err.is("hold-expired")) {
        setExpired(true);
      } else if (err instanceof ApiError && err.is("idempotency-key-reused")) {
        // Should be unreachable, since keyFor mints a new key when inputs change. Named anyway,
        // because the generic message would send someone into a retry that cannot succeed.
        setProblem("Something about this booking changed. Press Confirm again.");
      } else if (err instanceof ApiError && err.is("idempotency-key-in-progress")) {
        // The previous press is still being processed. Not a failure, so it says so.
        setProblem("Still confirming. Give it a second and press Confirm again.");
            } else if (err instanceof ApiError && err.is("validation-failed")) {
        // The server's own sentence, for example a malformed address.
        setProblem(err.message);
      }
      setBusy(false);
    }
  }

  async function release() {
    settledRef.current = true;
    setBusy(true);
    try {
      await api.releaseHold(holdId);
    } catch {
      // Releasing is a courtesy. If it fails the hold lapses on its own.
    }
    router.push(hold ? `/showtimes/${hold.showtimeId}` : "/");
  }

  if (holdQuery.loading) {
    return (
      <div className={styles.page}>
        <div className={styles.skeleton} />
      </div>
    );
  }

  if (holdQuery.error || !hold) {
    return (
      <div className={styles.page}>
        <div className={styles.panel}>
          <p>That hold could not be found.</p>
        </div>
        <Link href="/" className={styles.back}>
          Back to showtimes
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <HoldCountdown
        key={hold.holdId}
        ttlSeconds={hold.ttlSeconds}
        expiresAt={hold.expiresAt}
        seatName={seatList}
        onExpire={() => setExpired(true)}
      />

      <h1 className={styles.title}>
        {isOver ? `Your hold on ${seatList} ran out` : `Confirm your ${noun}`}
      </h1>

      {isOver ? (
        <div className={styles.panel}>
          <p className={styles.explain}>
            Holds last five minutes so nobody is kept waiting on a seat that never
            gets booked. {seatList} {verb} back on sale and {verb} still free a
            moment ago, so it is worth another try.
          </p>
          <Link href={`/showtimes/${hold.showtimeId}`} className={styles.primary}>
            Back to seats
          </Link>
          <Link href="/" className={styles.secondary}>
            Choose a different showtime
          </Link>
        </div>
      ) : (
        // Two columns on a wide screen: what you are buying, then what you do about it. Below
        // 900px it is one column and the source order already reads correctly.
        <div className={styles.layout}>
          <div className={styles.order}>
            <dl className={styles.summary}>
              {showtime && (
                <>
                  <Row label="Film" value={showtime.filmTitle} />
                  <Row label="When" value={dayAndTime(showtime.startsAt)} />
                  <Row label="Screen" value={showtime.screenName} />
                </>
              )}

                            {/* One line naming the seats. Tiers and costs are in the breakdown,
                               since a hold can span tiers. */}
              <Row
                label={count === 1 ? "Seat" : "Seats"}
                value={seatList}
              />

                            <PriceBreakdown
                groups={hold.pricingGroups}
                currency={hold.currency}
              />

              {/* The hold's own total, not the showtime's price. The showtime carries the
                 cheapest tier's price, which undercharged Premium and Executive seats. */}
              <div className={styles.total}>
                <dt>Total</dt>
                <dd className={`${styles.totalValue} tnum`}>
                  {money(hold.totalMinor, hold.currency)}
                </dd>
              </div>
            </dl>

            {/* The promise the price freeze makes, placed with the money rather than the
               countdown, which already says how long you have. */}
            <p className={styles.heldPrice}>
              This price is held for you until {clockTime(hold.expiresAt)}.
                            {hold.pricingGroups.some((group) => group.rules.length > 0) &&
                " Prices move as the house fills; yours will not."}
            </p>
          </div>

          <aside className={styles.action}>
            {user ? (
              <p className={styles.account}>
                Booking as {user.displayName}. This will appear in your bookings
                and the confirmation goes to {user.email}.
              </p>
            ) : (
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="email">
                  Email for your confirmation
                 
                </label>
                <input
                  id="email"
                  className={styles.input}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  maxLength={254}
                  placeholder="you@example.com"
                  disabled={busy}
                />
                                <p className={styles.fieldHint}>
                                  Required for a booking without an account. Your confirmation
                  is sent here. An address here is not an account: nobody has
                  verified it, so it is never used to decide who a booking
                  belongs to.
                </p>
              </div>
            )}

            {problem && <p className={styles.problem}>{problem}</p>}

            <button
              type="button"
              className={styles.confirm}
              onClick={confirm}
                            disabled={busy || (!user && !email.trim())}
            >
              {busy
                ? "Confirming..."
                : `Confirm booking · ${money(hold.totalMinor, hold.currency)}`}
            </button>

            <button
              type="button"
              className={styles.release}
              onClick={release}
              disabled={busy}
            >
              Release {seatList} and go back
            </button>
          </aside>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.row}>
      <dt className={styles.rowLabel}>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
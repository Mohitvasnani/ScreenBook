"use client";

import { Fragment, useEffect, useRef, useState } from "react";

import styles from "@/css/SeatMap.module.css";
import type { Seat as SeatType, Tier } from "@/types/api";
import { money } from "@/utils/format";
import { TIERS } from "@/utils/seatTiers";

import { Seat } from "./Seat";

// The room is drawn from the data: aisle_after gives the gangways and tier changes give the
// cross-aisles, so reseating a house is a migration, not a frontend change. Fit scales the house
// to the container, Zoom fixes seat size and scrolls. Fit is the default.

type View = "fit" | "zoom";

// Scroller position as fractions of the full width. Null when nothing scrolls, since a minimap
// would then lie.
type Viewport = { left: number; width: number };

// Seat numbers grouped into the blocks the aisles cut a row into: [3, 9] over 12 gives 1-3, 4-9,
// 10-12, and no aisles gives one block. Positions are sorted, deduplicated and clipped inside the
// row, so an aisle at the wall cannot leave an empty trailing block.
function blocksFrom(aisleAfter: number[], width: number): number[][] {
  if (width < 1) return [];

  const cuts = [...new Set(aisleAfter)]
    .filter((n) => Number.isInteger(n) && n >= 1 && n < width)
    .sort((a, b) => a - b);

  const blocks: number[][] = [];
  let start = 1;
  for (const end of [...cuts, width]) {
    blocks.push(Array.from({ length: end - start + 1 }, (_, i) => start + i));
    start = end + 1;
  }
  return blocks;
}

export function SeatMap({
  seats,
  aisleAfter,
  selectedIds,
  pending,
  onSelect,
}: {
  seats: SeatType[];
  // The room's own aisle positions, passed in rather than read from a constant.
  aisleAfter: number[];
  // A Set, so the per-seat lookup is O(1) across 120 seats.
  selectedIds: ReadonlySet<number>;
  pending: boolean;
  onSelect: (seat: SeatType) => void;
}) {
  // Not persisted. A returning visitor gets Fit again.
  const [view, setView] = useState<View>("fit");

  const rows = new Map<string, SeatType[]>();
  for (const seat of seats) {
    rows.set(seat.rowLabel, [...(rows.get(seat.rowLabel) ?? []), seat]);
  }

  // Sorted here rather than trusting API order, since cross-aisles need rows in sequence.
  const rowLabels = [...rows.keys()].sort();

  // Row width comes off the seats, so the API does not send it. Blocks are seat numbers, not
  // array positions, so a row with a missing seat still lands correctly.
  const width = seats.reduce((widest, seat) => Math.max(widest, seat.seatNumber), 0);
  const blocks = blocksFrom(aisleAfter, width);

  const gridRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [focusedId, setFocusedId] = useState<number | null>(null);
  const [viewport, setViewport] = useState<Viewport | null>(null);

  // Measures the scroller instead of calculating from seat counts, so the minimap stays right if
  // the CSS changes. Cleared when nothing overflows.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || view !== "zoom") {
      setViewport(null);
      return;
    }

    const measure = () => {
      if (el.scrollWidth - el.clientWidth <= 1) {
        setViewport(null);
        return;
      }
      setViewport({
        left: el.scrollLeft / el.scrollWidth,
        width: el.clientWidth / el.scrollWidth,
      });
    };

    measure();
    // passive: this listener never calls preventDefault, so it cannot block scrolling.
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);

    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [view]);

  // Centres the scroller on the touched point. behavior auto, not smooth, because an animation
  // would lag behind a drag.
  function seek(event: React.PointerEvent<HTMLDivElement>) {
    const el = scrollerRef.current;
    if (!el) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientX - rect.left) / rect.width;
    el.scrollTo({ left: fraction * el.scrollWidth - el.clientWidth / 2 });
  }

  // Lookup by position for arrow navigation, built once per render.
  const byPosition = new Map<string, SeatType>();
  for (const seat of seats) {
    byPosition.set(`${seat.rowLabel}:${seat.seatNumber}`, seat);
  }
  const at = (row: string | undefined, number: number) =>
    row ? byPosition.get(`${row}:${number}`) : undefined;

  // The one seat in the tab order. Falls back to the first seat so the grid is always reachable.
  const tabStopId = focusedId ?? seats[0]?.id ?? null;

  function moveFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    const current = seats.find((s) => s.id === tabStopId);
    if (!current) return;

    const rowIndex = rowLabels.indexOf(current.rowLabel);
    const inRow = (rows.get(current.rowLabel) ?? [])
      .slice()
      .sort((a, b) => a.seatNumber - b.seatNumber);

    let target: SeatType | undefined;
    switch (event.key) {
      case "ArrowRight":
        target = at(current.rowLabel, current.seatNumber + 1);
        break;
      case "ArrowLeft":
        target = at(current.rowLabel, current.seatNumber - 1);
        break;
      case "ArrowDown":
        target = at(rowLabels[rowIndex + 1], current.seatNumber);
        break;
      case "ArrowUp":
        target = at(rowLabels[rowIndex - 1], current.seatNumber);
        break;
      case "Home":
        target = inRow[0];
        break;
      case "End":
        target = inRow.at(-1);
        break;
      default:
        return;
    }
    if (!target) return;

    // Only once a move is possible, so Arrow at the edge still scrolls the page.
    event.preventDefault();
    setFocusedId(target.id);
    gridRef.current
      ?.querySelector<HTMLButtonElement>(`[data-seat-id="${target.id}"]`)
      ?.focus();
  }

  // Keeps the tab stop where focus actually landed, so arrow keys continue from the right place.
  function trackFocus(event: React.FocusEvent<HTMLDivElement>) {
    const id = (event.target as HTMLElement).dataset?.seatId;
    if (id) setFocusedId(Number(id));
  }

  // Every seat in a row shares its tier, so the first one speaks for the row.
  const tierOfRow = (label: string): Tier | null =>
    rows.get(label)?.[0]?.tier ?? null;

  return (
    <div className={`${styles.root} ${view === "zoom" ? styles.zoom : ""}`}>
      <div className={styles.toolbar} role="group" aria-label="Seat map size">
        <ViewButton current={view} value="fit" onPick={setView}>
          Fit
        </ViewButton>
        <ViewButton current={view} value="zoom" onPick={setView}>
          Zoom
        </ViewButton>
      </div>

      {viewport && (
        <Minimap
          rowLabels={rowLabels}
          rows={rows}
          blocks={blocks}
          selectedIds={selectedIds}
          viewport={viewport}
          onSeek={seek}
        />
      )}

      {/* Only this scrolls, so the way back to Fit stays on screen. */}
      <div className={styles.scroller} ref={scrollerRef}>
        <div className={styles.stage}>
          <div className={styles.screenWrap} aria-hidden>
            <svg
              className={styles.curve}
              viewBox="0 0 560 50"
              preserveAspectRatio="none"
              fill="none"
            >
              <path d="M8 40 Q280 0 552 40 L552 50 L8 50 Z" fill="currentColor" fillOpacity="0.08" />
              <path d="M8 40 Q280 0 552 40" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
            </svg>
            <span className={styles.screen}>SCREEN</span>
          </div>

          <div
            className={styles.rows}
            ref={gridRef}
            role="grid"
            aria-label="Seat map"
            onKeyDown={moveFocus}
            onFocusCapture={trackFocus}
          >
            {rowLabels.map((rowLabel, i) => {
              const rowSeats = rows.get(rowLabel) ?? [];
              const tier = tierOfRow(rowLabel);
              // A cross-aisle goes wherever the tier changes, the front row included, which
              // labels the cheapest tier.
              const tierStarts =
                tier !== null && (i === 0 || tierOfRow(rowLabels[i - 1]) !== tier);

              return (
                <Fragment key={rowLabel}>
                  {tierStarts && tier && (
                    <div
                      className={styles.crossAisle}
                      style={{ ["--tier-color" as string]: TIERS[tier].cssVar }}
                    >
                      <span className={styles.aisleRule} />
                                           <span className={styles.aisleLabel}>{bandLabel(seats, tier)}</span>
                      <span className={styles.aisleRule} />
                    </div>
                  )}

                  <div className={styles.row}>
                    <span className={`${styles.rowLabel} tnum`}>{rowLabel}</span>

                    <div className={styles.blocks}>
                      {blocks.map((block, blockIndex) => (
                        <div
                          key={blockIndex}
                          className={styles.block}
                          // In fit, blocks grow with their seat count so every seat is the same
                          // width. Zoom overrides this with a fixed size.
                          style={{ flexGrow: block.length }}
                        >
                          {block.map((number) => {
                            const seat = rowSeats.find((s) => s.seatNumber === number);
                            if (!seat) return <div key={number} className={styles.gap} />;
                            return (
                              <div key={seat.id} className={styles.slot}>
                                <Seat
                                  seat={seat}
                                  selected={selectedIds.has(seat.id)}
                                  pending={pending}
                                  onSelect={onSelect}
                                  tabIndex={seat.id === tabStopId ? 0 : -1}
                                />
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>

                    <span className={`${styles.rowLabelEnd} tnum`}>{rowLabel}</span>
                  </div>
                </Fragment>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// The whole house at a glance, with a box around what is on screen. Zoom only. It shares the
// grid's blocks, so the aisles cannot disagree. aria-hidden on purpose: the grid's seats are
// already buttons, so a second copy would only double the tab order.
function Minimap({
  rowLabels,
  rows,
  blocks,
  selectedIds,
  viewport,
  onSeek,
}: {
  rowLabels: string[];
  rows: Map<string, SeatType[]>;
  blocks: number[][];
  selectedIds: ReadonlySet<number>;
  viewport: Viewport;
  onSeek: (event: React.PointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      className={styles.minimap}
      aria-hidden
      // Pointer events cover touch, pen and mouse. Capture keeps a drag tracking after the finger
      // leaves the minimap.
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        onSeek(event);
      }}
      onPointerMove={(event) => {
        if (event.buttons !== 0) onSeek(event);
      }}
    >
      <div className={styles.miniRows}>
        {rowLabels.map((rowLabel) => {
          const rowSeats = rows.get(rowLabel) ?? [];
          return (
            <div key={rowLabel} className={styles.miniRow}>
              {blocks.map((block, blockIndex) => (
                <div key={blockIndex} className={styles.miniBlock}>
                  {block.map((number) => {
                    const seat = rowSeats.find((s) => s.seatNumber === number);
                    if (!seat) return <span key={number} className={styles.miniGap} />;

                    if (selectedIds.has(seat.id)) {
                      return <span key={seat.id} className={styles.miniYours} />;
                    }
                    if (seat.status !== "AVAILABLE") {
                      return <span key={seat.id} className={styles.miniTaken} />;
                    }
                    return (
                      <span
                        key={seat.id}
                        className={styles.miniFree}
                        style={{ ["--mini-tint" as string]: TIERS[seat.tier].cssVar }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {/* Positioned from the scroller's numbers. Row labels sit outside the seats in the real
         map, so the box is off by about three percent, which nobody sees. */}
      <div
        className={styles.miniViewport}
        style={{
          left: `${viewport.left * 100}%`,
          width: `${viewport.width * 100}%`,
        }}
      />
    </div>
  );
}

// aria-pressed, not a radio group: two buttons that change how the same thing is drawn.
function ViewButton({
  current,
  value,
  onPick,
  children,
}: {
  current: View;
  value: View;
  onPick: (view: View) => void;
  children: React.ReactNode;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      className={active ? styles.viewButtonActive : styles.viewButton}
      aria-pressed={active}
      onClick={() => onPick(value)}
    >
      {children}
    </button>
  );
}
// "NORMAL · ₹200" in the cross-aisle that opens each tier, from Seat.priceMinor, which is already
// post-rules. If seats in a band ever differ, it shows "from" and the lowest, so it cannot start
// lying. Kept out of the seat squares, where it is unreadable in fit view.
function bandLabel(seats: SeatType[], tier: Tier): string {
  const inBand = seats.filter((seat) => seat.tier === tier);
  const first = inBand[0];
  if (!first) return TIERS[tier].label.toUpperCase();

  // tierName is the server's label, so the code-to-text mapping lives in one place. TIERS is the
  // fallback.
  const name = (first.tierName || TIERS[tier].label).toUpperCase();

  const lowest = inBand.reduce(
    (low, seat) => Math.min(low, seat.priceMinor),
    first.priceMinor,
  );
  const varies = inBand.some((seat) => seat.priceMinor !== lowest);

  return `${name} · ${varies ? "from " : ""}${money(lowest, first.currency)}`;
}
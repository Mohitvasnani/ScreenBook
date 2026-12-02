import styles from "@/css/RouteLegend.module.css";
import { money } from "@/utils/format";
import { ROUTE_COLOURS, ROUTE_LABELS, type RoutePick } from "@/utils/routes";

/* A key for the pin colours, and one line about the route the viewer asked
   for. Nothing here fetches: a road route is fetched by clicking a pin, so
   there is no button. The note is the only moving part and the parent decides
   what it says. */
export function RouteLegend({
  picks,
  note,
  showScale = false,
}: {
  picks: RoutePick[];
  note: string | null;
  showScale?: boolean;
}) {
  if (picks.length === 0) return null;

  return (
    <div className={styles.legend}>
      <ul className={styles.rows} aria-label="Highlighted cinemas">
        {picks.map((pick) => (
          <li key={pick.cinema.id} className={styles.row}>
            <span
              className={styles.swatch}
              style={{ background: ROUTE_COLOURS[pick.kinds[0]] }}
              aria-hidden
            />
            <span className={styles.text}>
              <span className={styles.kind}>
                {pick.kinds.map((kind) => ROUTE_LABELS[kind]).join(", ")}
              </span>
              <span className={styles.name}>{pick.cinema.name}</span>
            </span>
            {pick.cinema.fromPriceMinor !== null && (
              <span className={`${styles.figure} tnum`}>
                from {money(pick.cinema.fromPriceMinor, pick.cinema.currency)}
              </span>
            )}
          </li>
        ))}
      </ul>

      {showScale && (
        <div className={styles.scale} aria-label="Price from cheaper to dearer">
          <span>Cheaper</span>
          <span className={styles.ramp} aria-hidden />
          <span>Dearer</span>
        </div>
      )}

      {note && (
        <p className={styles.note} role="status">
          {note}
        </p>
      )}
    </div>
  );
}

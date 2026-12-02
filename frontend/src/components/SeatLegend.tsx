import seatStyles from "@/css/Seat.module.css";
import styles from "@/css/SeatLegend.module.css";

// Imports Seat.module.css on purpose, so the swatches are the same states the map draws and
// cannot drift. Each swatch is a real .seat in a 16px box, since a plain square would need its
// own border rules that could fight the state's, depending on stylesheet order. Drawn in the
// Normal tint, because the legend is about state, not tier.
const ITEMS = [
  { label: "Free", state: seatStyles.available, mark: null },
  { label: "Yours", state: seatStyles.selected, mark: null },
  { label: "Held by someone", state: seatStyles.held, mark: "held" },
  { label: "Booked", state: seatStyles.booked, mark: null },
];

export function SeatLegend() {
  return (
    <ul className={styles.root}>
      {ITEMS.map((item) => (
        <li key={item.label} className={styles.item}>
          <span aria-hidden className={styles.swatchBox}>
            <span className={`${seatStyles.seat} ${seatStyles.normal} ${item.state}`}>
              {item.mark === "held" && <span className={seatStyles.heldMark} />}
            </span>
          </span>
          {item.label}
        </li>
      ))}
           <li className={styles.hint}>Arrow keys move · Enter selects</li>
    </ul>
  );
}
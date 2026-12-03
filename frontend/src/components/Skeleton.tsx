import styles from "@/css/Skeleton.module.css";

// No use client: nothing interactive and no state, so it stays a server component and ships no
// JavaScript. aria-hidden, with a live region elsewhere, on purpose: a screen reader should hear
// loading once from whatever knows what is loading, not a dozen times from grey rectangles.
export function Skeleton({
  width,
  height,
  text = false,
  className,
}: {
  // Any CSS length. A percentage usually suits, so the placeholder tracks the container the real
  // content fills.
  width?: string;
  height?: string;
  // Sizes to one line of body text, for placeholder copy rather than blocks.
  text?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`${styles.skeleton} ${text ? styles.text : ""} ${className ?? ""}`}
      style={{ width, height }}
    />
  );
}

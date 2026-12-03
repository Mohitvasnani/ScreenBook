import styles from "@/css/Poster.module.css";

// TMDB's CDN. The API's path is appended to a size segment, so the caller picks the file size: a
// listing of twelve thumbnails should not pull twelve 500px posters. Sizes are TMDB's fixed set,
// hence a union and not a pixel width.
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

type PosterSize = "w185" | "w342";

interface Props {
  posterPath: string | null;
  // The film's title. Not rendered, but without alt text a screen reader announces the image as
  // nothing.
  title: string;
  size: PosterSize;
}

export function Poster({ posterPath, title, size }: Props) {
  // A placeholder element, so a film without a poster does not collapse the layout around it.
  if (!posterPath) {
    return <div className={styles.placeholder} aria-hidden />;
  }

  return (
    // A plain img, not next/image: Next's optimiser fetches the file server-side and serves a
    // copy from this domain, which is re-hosting, against the TMDB decision. loading and decoding
    // are the useful bits, and each is one attribute.
    <img
      className={styles.poster}
      src={`${TMDB_IMAGE_BASE}/${size}${posterPath}`}
      alt={`Poster for ${title}`}
      loading="lazy"
      decoding="async"
    />
  );
}

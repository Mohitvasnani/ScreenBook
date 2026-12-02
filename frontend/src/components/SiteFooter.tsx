import Image from "next/image";
import Link from "next/link";

import styles from "@/css/SiteFooter.module.css";

// The footer says what this is: a backend exercise, with its source, API docs and author one
// click away, on every page. Credits sit in a bottom bar, apart from the navigation, so the
// required text does not read as part of it.
const REPO_URL = "https://github.com/Mohitvasnani/ScreenBook";
const API_DOCS_URL = "https://cinebook-67pa.onrender.com/swagger-ui/index.html";
const GITHUB_URL = "https://github.com/mohitvasnani";
const EMAIL = "mohitvasnani47@gmail.com";
const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";
const TMDB_URL = "https://www.themoviedb.org/";
const ORS_URL = "https://openrouteservice.org/";

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        {/* The lockup as an image, since the letterforms are the brand and already outlined in
           the SVG, so a failed webfont cannot change them. alt carries the name. */}
        <div className={styles.brand}>
          <Link href="/" className={styles.logoLink} aria-label="ScreenBook, home">
            <Image
              src="/logo.svg"
              alt="ScreenBook"
              width={612}
              height={84}
              style={{ height: "26px", width: "auto" }}
              className={styles.logo}
            />
          </Link>

          <p className={styles.strapline}>
            A seat booking system in Java 21 and Spring Boot 4. Two people, one
            seat, exactly one winner.
          </p>
        </div>

        <nav className={styles.column} aria-labelledby="footer-project">
          <h2 id="footer-project" className={styles.columnTitle}>
            Project
          </h2>
          <a href={REPO_URL} className={styles.link}>
            Repository
          </a>
          <a href={API_DOCS_URL} className={styles.link}>
            API docs (OpenAPI)
          </a>
          <Link href="/race" className={styles.link}>
            Race demo
          </Link>
        </nav>

        <div className={styles.column}>
          <h2 className={styles.columnTitle}>Contact</h2>
          <a href={`mailto:${EMAIL}`} className={styles.link}>
            {EMAIL}
          </a>
          <a href={GITHUB_URL} className={styles.link}>
            github.com/mohitvasnani
          </a>
        </div>
      </div>

      <div className={styles.bottom}>
        <div className={styles.bottomInner}>
          {/* OpenStreetMap data (ODbL) needs this credit wherever cinema names show, not only
             beside the map, so it lives here. Basemap tiles carry their own credit inside the
map. */}
          <p className={styles.fine}>
            Cinema locations from{" "}
            <a href={OSM_COPYRIGHT_URL}>OpenStreetMap contributors</a>, licensed
            ODbL. Screenings, seats and prices are generated.
          </p>

          {/* TMDB asks for this wording, with the disclaimer, wherever their data shows. Posters
             are hotlinked from their CDN and never re-hosted. */}
          <p className={styles.fine}>
            Film data from <a href={TMDB_URL}>TMDB</a>. This product uses the
            TMDB API but is not endorsed or certified by TMDB.
          </p>
          
          <p className={styles.fine}>
            Road routes by <a href={ORS_URL}>openrouteservice</a>.
          </p>
        </div>
      </div>
    </footer>
  );
}

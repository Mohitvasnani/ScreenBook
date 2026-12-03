package com.mohit.screenbook.catalogue;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Gives every cinema its screens and every screen its seats. V18 did this once as a migration, so
 * cinemas added later would have no rooms. The SQL below is a verbatim copy of V18's two blocks,
 * and a re-run inserts nothing. Room shapes are hardcoded rather than in SeedProperties, because
 * they are the three shapes the system models, not tuning knobs.
 */
@Component
public class RoomSeeder {

    // Screens, from V18. The count depends on name and id: recognised chains get three, Raj Mandir
    // one hall, the rest one or two. Deterministic, so the same rooms appear every run.
    private static final String SCREENS = """
            INSERT INTO screen (cinema_id, name, hall_class, aisle_after)
            SELECT c.id,
                   CASE WHEN p.screens = 1 THEN 'Main Hall' ELSE 'Screen ' || n.n END,
                   CASE WHEN c.name = 'Raj Mandir Cinemas'  THEN 'LUXURY'
                        WHEN p.chain AND n.n = p.screens     THEN 'LUXURY'
                        ELSE 'STANDARD' END,
                   CASE WHEN c.name = 'Raj Mandir Cinemas' THEN '{4,12}'::int[]
                        WHEN (c.id + n.n) % 3 = 0          THEN '{5}'::int[]
                        WHEN (c.id + n.n) % 3 = 1          THEN '{3,9}'::int[]
                        ELSE                                    '{4,12}'::int[]
                   END
            FROM cinema c
            CROSS JOIN LATERAL (
                SELECT c.name ~* '(PVR|INOX|Cinepolis|Cineworld|Odeon|Vue|Everyman|Picturehouse|Omniplex|Carnival|Movietime|Adlabs|Multiplex|IMAX)'
                       AS chain
            ) k
            CROSS JOIN LATERAL (
                SELECT k.chain,
                       CASE WHEN c.name = 'Raj Mandir Cinemas' THEN 1
                            WHEN k.chain                       THEN 3
                            ELSE 1 + (c.id % 2) END AS screens
            ) p
            CROSS JOIN LATERAL generate_series(1, p.screens) AS n(n)
            WHERE NOT EXISTS (SELECT 1 FROM screen s WHERE s.cinema_id = c.id)
            """;

    // Seats, from V18. Room size is read back from aisle_after, so there is no second source of
    // truth. Tier bands are proportional: front half Normal, next 30 percent Premium, back 20
    // percent Executive.
    private static final String SEATS = """
            INSERT INTO seat (screen_id, row_label, seat_number, tier)
            SELECT sc.id,
                   chr(64 + r.n),
                   col.n,
                   CASE WHEN r.n <= d.n_rows * 0.5 THEN 'NORMAL'
                        WHEN r.n <= d.n_rows * 0.8 THEN 'PREMIUM'
                        ELSE 'EXECUTIVE' END
            FROM screen sc
            CROSS JOIN LATERAL (
                SELECT CASE WHEN sc.aisle_after = '{5}'::int[]   THEN 8
                            WHEN sc.aisle_after = '{3,9}'::int[] THEN 10
                            ELSE 14 END AS n_rows,
                       CASE WHEN sc.aisle_after = '{5}'::int[]   THEN 10
                            WHEN sc.aisle_after = '{3,9}'::int[] THEN 12
                            ELSE 16 END AS n_cols
            ) d
            CROSS JOIN LATERAL generate_series(1, d.n_rows) AS r(n)
            CROSS JOIN LATERAL generate_series(1, d.n_cols) AS col(n)
            WHERE NOT EXISTS (SELECT 1 FROM seat s WHERE s.screen_id = sc.id)
            """;

    private final JdbcClient jdbc;

    RoomSeeder(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * One transaction, because seats select from screen: a cinema gets both or neither.
     */
    @Transactional
    public Result seed() {
        int screens = jdbc.sql(SCREENS).update();
        int seats = jdbc.sql(SEATS).update();
        return new Result(screens, seats);
    }

    public record Result(int screens, int seats) {
    }
}
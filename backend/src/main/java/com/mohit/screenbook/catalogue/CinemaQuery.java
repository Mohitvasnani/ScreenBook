package com.mohit.screenbook.catalogue;

import com.mohit.screenbook.common.NotFoundException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;

/**
 * location is geography, which JDBC cannot read, so each query pulls latitude and longitude out in
 * SQL. ST_Y is latitude and ST_X is longitude, the reverse of ST_MakePoint(lon, lat).
 */
@Repository
public class CinemaQuery {

    // Every cinema, or those in one country. A country filter rather than a bounding box, because
    // the opening view is the whole planet. One template, so the planner sees a plain equality.
    // LEFT JOIN keeps cinemas with no screens, and GROUP BY ci.id alone is valid because it is the
    // primary key.
    private static final String ALL_TEMPLATE = """
            SELECT ci.id                        AS id,
                   ci.name                      AS name,
                   ci.city                      AS city,
                   ci.state                     AS state,
                   ci.country                   AS country,
                   ST_Y(ci.location::geometry)  AS latitude,
                   ST_X(ci.location::geometry)  AS longitude,
                   ci.currency                  AS currency,
                   count(sc.id)                 AS screen_count
            FROM cinema ci
            LEFT JOIN screen sc ON sc.cinema_id = ci.id
            %s
            GROUP BY ci.id
            ORDER BY ci.city, ci.name
            """;

    private static final String ALL = ALL_TEMPLATE.formatted("");

    private static final String ALL_IN_COUNTRY =
            ALL_TEMPLATE.formatted("WHERE ci.country = :country");

    // EXISTS rather than a join, so a cinema counts once however many screenings match. Same
    // starts_at > now() test as the listing.
    private static final String SHOWING = """
            EXISTS (SELECT 1
                      FROM showtime st
                      JOIN screen s ON s.id = st.screen_id
                     WHERE s.cinema_id = ci.id
                       AND st.film_id  = :filmId
                       AND st.starts_at > now())
            """;

    private static final String ALL_SHOWING =
            ALL_TEMPLATE.formatted("WHERE " + SHOWING);

    private static final String ALL_IN_COUNTRY_SHOWING =
            ALL_TEMPLATE.formatted("WHERE ci.country = :country AND " + SHOWING);

    // One row per city for the globe pins. No join to screen, which would multiply each cinema by
    // its screen count and skew both the count and the centroid. Grouped on country, state and city
    // because names repeat.
    private static final String CITIES = """
            SELECT ci.country  AS country,
                   ci.state    AS state,
                   ci.city     AS city,
                   count(*)    AS cinema_count,
                   ST_Y(ST_Centroid(ST_Collect(ci.location::geometry))) AS latitude,
                   ST_X(ST_Centroid(ST_Collect(ci.location::geometry))) AS longitude
            FROM cinema ci
            GROUP BY ci.country, ci.state, ci.city
            ORDER BY ci.country, ci.city
            """;

    // KNN with <->, which the GiST index answers nearest-first. The origin is written out twice
    // because the index scan needs a parameter-built operand, not a CTE. use_spheroid is false so
    // distances agree with the ordering.
    private static final String NEAREST = """
            SELECT ci.id                        AS id,
                   ci.name                      AS name,
                   ci.city                      AS city,
                   ci.state                     AS state,
                   ci.country                   AS country,
                   ST_Y(ci.location::geometry)  AS latitude,
                   ST_X(ci.location::geometry)  AS longitude,
                   ci.currency                  AS currency,
                   count(sc.id)                 AS screen_count,
                   ST_Distance(
                       ci.location,
                       ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                       false)                   AS distance_metres
            FROM cinema ci
            LEFT JOIN screen sc ON sc.cinema_id = ci.id
            GROUP BY ci.id
            ORDER BY ci.location <-> ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography
            LIMIT :limit
            """;

    // ST_DWithin is index-aware, unlike a WHERE on ST_Distance. use_spheroid is false to match
    // NEAREST, so a cinema on the line never reports a distance beyond the radius.
    private static final String WITHIN = """
            SELECT ci.id                        AS id,
                   ci.name                      AS name,
                   ci.city                      AS city,
                   ci.state                     AS state,
                   ci.country                   AS country,
                   ST_Y(ci.location::geometry)  AS latitude,
                   ST_X(ci.location::geometry)  AS longitude,
                   ci.currency                  AS currency,
                   count(sc.id)                 AS screen_count,
                   ST_Distance(
                       ci.location,
                       ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                       false)                   AS distance_metres
            FROM cinema ci
            LEFT JOIN screen sc ON sc.cinema_id = ci.id
            WHERE ST_DWithin(
                      ci.location,
                      ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                      :metres,
                      false)
            GROUP BY ci.id
            ORDER BY ci.location <-> ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography
            """;

    private static final String DETAIL = """
            SELECT ci.id                        AS id,
                   ci.name                      AS name,
                   ci.city                      AS city,
                   ci.state                     AS state,
                   ci.country                   AS country,
                   ci.address                   AS address,
                   ST_Y(ci.location::geometry)  AS latitude,
                   ST_X(ci.location::geometry)  AS longitude,
                   ci.currency                  AS currency,
                   ci.timezone                  AS timezone,
                   count(sc.id)                 AS screen_count
            FROM cinema ci
            LEFT JOIN screen sc ON sc.cinema_id = ci.id
            WHERE ci.id = :cinemaId
            GROUP BY ci.id
            """;

    private final JdbcClient jdbc;

    CinemaQuery(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<CinemaSummary> all() {
        return jdbc.sql(ALL)
                .query((rs, rowNum) -> toSummary(rs))
                .list();
    }

    /**
     * An unknown code is an empty list: the country table already defines which codes exist.
     */
    @Transactional(readOnly = true)
    public List<CinemaSummary> inCountry(String country) {
        return jdbc.sql(ALL_IN_COUNTRY)
                .param("country", country)
                .query((rs, rowNum) -> toSummary(rs))
                .list();
    }

    /**
     * An unknown film is an empty list, not a 404.
     */
    @Transactional(readOnly = true)
    public List<CinemaSummary> showing(long filmId, String country) {
        if (country == null) {
            return jdbc.sql(ALL_SHOWING)
                    .param("filmId", filmId)
                    .query((rs, rowNum) -> toSummary(rs))
                    .list();
        }
        return jdbc.sql(ALL_IN_COUNTRY_SHOWING)
                .param("filmId", filmId)
                .param("country", country)
                .query((rs, rowNum) -> toSummary(rs))
                .list();
    }

    @Transactional(readOnly = true)
    public List<CinemaCity> cities() {
        return jdbc.sql(CITIES)
                .query((rs, rowNum) -> new CinemaCity(
                        rs.getString("country"),
                        rs.getString("state"),
                        rs.getString("city"),
                        rs.getInt("cinema_count"),
                        rs.getDouble("latitude"),
                        rs.getDouble("longitude")))
                .list();
    }

    @Transactional(readOnly = true)
    public List<NearestCinema> nearest(double lat, double lon, int limit) {
        return jdbc.sql(NEAREST)
                .param("lat", lat)
                .param("lon", lon)
                .param("limit", limit)
                .query((rs, rowNum) -> toNearest(rs))
                .list();
    }

    @Transactional(readOnly = true)
    public List<NearestCinema> within(double lat, double lon, int metres) {
        return jdbc.sql(WITHIN)
                .param("lat", lat)
                .param("lon", lon)
                .param("metres", metres)
                .query((rs, rowNum) -> toNearest(rs))
                .list();
    }

    /**
     * A missing cinema is a 404 here, not an Optional for the caller to unwrap.
     */
    @Transactional(readOnly = true)
    public CinemaDetail detail(long cinemaId) {
        return jdbc.sql(DETAIL)
                .param("cinemaId", cinemaId)
                .query((rs, rowNum) -> new CinemaDetail(
                        rs.getLong("id"),
                        rs.getString("name"),
                        rs.getString("city"),
                        rs.getString("state"),
                        rs.getString("country"),
                        rs.getString("address"),
                        rs.getDouble("latitude"),
                        rs.getDouble("longitude"),
                        rs.getString("currency"),
                        rs.getString("timezone"),
                        rs.getInt("screen_count")))
                .optional()
                .orElseThrow(() -> new NotFoundException(
                        "No cinema with id %d.".formatted(cinemaId)));
    }

    private static CinemaSummary toSummary(ResultSet rs) throws SQLException {
        return new CinemaSummary(
                rs.getLong("id"),
                rs.getString("name"),
                rs.getString("city"),
                rs.getString("state"),
                rs.getString("country"),
                rs.getDouble("latitude"),
                rs.getDouble("longitude"),
                rs.getString("currency"),
                rs.getInt("screen_count"));
    }

    private static NearestCinema toNearest(ResultSet rs) throws SQLException {
        return new NearestCinema(
                rs.getLong("id"),
                rs.getString("name"),
                rs.getString("city"),
                rs.getString("state"),
                rs.getString("country"),
                rs.getDouble("latitude"),
                rs.getDouble("longitude"),
                rs.getString("currency"),
                rs.getInt("screen_count"),
                (int) Math.round(rs.getDouble("distance_metres")),
                null);
    }
}
package com.mohit.screenbook.catalogue;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * Nothing reads this entity. It exists so ddl-auto=validate can check the showtime table at
 * startup. Reads go through ShowtimeQuery. No price or currency field: price comes from
 * hall_class_tier_price and currency from the cinema, so a copy here would be a second source of
 * truth.
 */
@Entity
@Table(name = "showtime")
public class Showtime {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "film_id", nullable = false)
    private Long filmId;

    @Column(name = "screen_id", nullable = false)
    private Long screenId;

    @Column(name = "starts_at", nullable = false)
    private Instant startsAt;

    protected Showtime() {
    }

    public Long getId() { return id; }
    public Long getFilmId() { return filmId; }
    public Long getScreenId() { return screenId; }
    public Instant getStartsAt() { return startsAt; }
}
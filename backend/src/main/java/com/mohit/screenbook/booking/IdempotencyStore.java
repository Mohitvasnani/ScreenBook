package com.mohit.screenbook.booking;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;

/**
 * The idempotency table in plain SQL. REQUIRES_NEW on every method: the claim must commit and be
 * visible to a concurrent request before the booking runs, and that would break silently if a
 * caller ever became transactional.
 */
@Repository
public class IdempotencyStore {

    /**
     * ON CONFLICT DO NOTHING rather than catching a duplicate key: a constraint violation poisons
     * the transaction.
     */
    private static final String CLAIM = """
            INSERT INTO idempotency_key (key, request_hash)
            VALUES (:key, :hash)
            ON CONFLICT (key) DO NOTHING
            """;

    private static final String FIND = """
            SELECT request_hash, booking_reference
            FROM idempotency_key
            WHERE key = :key
            """;

    private static final String COMPLETE = """
            UPDATE idempotency_key
               SET booking_reference = :reference
             WHERE key = :key
            """;

    private static final String RELEASE = "DELETE FROM idempotency_key WHERE key = :key";

    private final JdbcClient jdbc;

    IdempotencyStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * A claimed key with no booking yet is an attempt in flight.
     */
    public record Claim(String requestHash, String bookingReference) {
        public boolean finished() {
            return bookingReference != null;
        }
    }

    /**
     * True if this request claimed the key.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean claim(String key, String requestHash) {
        return jdbc.sql(CLAIM)
                .param("key", key)
                .param("hash", requestHash)
                .update() == 1;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW, readOnly = true)
    public Optional<Claim> find(String key) {
        return jdbc.sql(FIND)
                .param("key", key)
                .query((rs, rowNum) -> new Claim(
                        rs.getString("request_hash"),
                        rs.getString("booking_reference")))
                .optional();
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void complete(String key, String bookingReference) {
        jdbc.sql(COMPLETE)
                .param("key", key)
                .param("reference", bookingReference)
                .update();
    }

    /**
     * Hands the key back after a failed attempt, so a real retry is not blocked forever.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void release(String key) {
        jdbc.sql(RELEASE).param("key", key).update();
    }
}
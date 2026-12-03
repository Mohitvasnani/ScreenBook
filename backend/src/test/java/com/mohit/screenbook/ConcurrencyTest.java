package com.mohit.screenbook;

import com.mohit.screenbook.booking.BookingService;
import com.mohit.screenbook.common.HoldAlreadyConvertedException;
import com.mohit.screenbook.common.SeatsUnavailableException;
import com.mohit.screenbook.common.UnavailableSeat;
import com.mohit.screenbook.hold.HoldResponse;
import com.mohit.screenbook.hold.HoldService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.mohit.screenbook.booking.BookingResponse;
import com.mohit.screenbook.booking.IdempotentBookings;
import com.mohit.screenbook.common.IdempotencyKeyInProgressException;
import com.mohit.screenbook.common.IdempotencyKeyReusedException;


import org.springframework.test.context.ActiveProfiles;
import static org.junit.jupiter.api.Assertions.assertTrue;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * Deliberately not @Transactional. A test transaction would make every thread share one connection
 * and leave nothing concurrent to test, and its rollback would hide that nothing was proved. Rows
 * are left behind; the container is thrown away, and each test picks fresh seats from the
 * availability view.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@ActiveProfiles("test")
class ConcurrencyTest {

    /**
     * Eight, not eighty: each contender holds a connection while blocked on the seat lock and
     * Hikari's default pool is ten. More would hang on the pool, the honest limit of a pessimistic
     * lock.
     */
    private static final int CONTENDERS = 8;

    /**
     * Any valid address. These tests are about the seat, not the owner.
     */
    private static final String GUEST_EMAIL = "guest@example.com";

    @Autowired
    HoldService holds;

    @Autowired
    IdempotentBookings idempotent;

    @Autowired
    BookingService bookings;

    @Autowired
    JdbcClient jdbc;

    @Test
    @DisplayName("eight simultaneous claims on one seat produce exactly one hold")
    void claimRace() throws Exception {
        Target target = someAvailableSeat();

        List<String> outcomes = runTogether(CONTENDERS, () -> {
            try {
                holds.claim(target.showtimeId(), List.of(target.seatId()), null);
                return "WON";
            } catch (SeatsUnavailableException e) {
                return "LOST";
            }
        });

        assertEquals(1, count(outcomes, "WON"),
                "exactly one claim should win");
        assertEquals(CONTENDERS - 1, count(outcomes, "LOST"),
                "every other claim should be told the seat is unavailable");
        assertEquals(1, liveHolds(target.showtimeId(), target.seatId()),
                "the database should contain exactly one live hold for that seat");
    }

    @Test
    @DisplayName("two simultaneous confirmations of one hold produce exactly one booking")
    void confirmRace() throws Exception {
        Target target = someAvailableSeat();
        HoldResponse hold = holds.claim(target.showtimeId(), List.of(target.seatId()), null);
        UUID holdId = hold.holdId();

        List<String> outcomes = runTogether(2, () -> {
            try {
                bookings.confirm(holdId, null, GUEST_EMAIL);
                return "WON";
            } catch (HoldAlreadyConvertedException e) {
                return "LOST";
            }
        });

        assertEquals(1, count(outcomes, "WON"),
                "exactly one confirmation should win");
        assertEquals(1, count(outcomes, "LOST"),
                "the other should be told the hold is already converted");
        assertEquals(1, bookedSeats(target.showtimeId(), target.seatId()),
                "the database should contain exactly one booked seat");
    }

    /**
     * Why locks are taken in sorted order. Two requests want the same two seats in opposite orders;
     * taken as asked, each holds one and waits for the other, and Postgres kills one with 40P01
     * (CannotAcquireLockException). Ascending order makes the cycle unformable. One wins, the other
     * gets a clean 409. To see this test earn its keep, delete .sorted() in HoldService.claim and
     * rerun.
     */
    @Test
    @DisplayName("opposite claim orders on the same seats do not deadlock")
    void noDeadlockOnOppositeOrders() throws Exception {
        List<Target> pair = availableSeatsInOneShowtime(2);
        long showtimeId = pair.getFirst().showtimeId();
        long low = pair.get(0).seatId();
        long high = pair.get(1).seatId();

        Callable<String> ascending = () -> attemptClaim(showtimeId, List.of(low, high));
        Callable<String> descending = () -> attemptClaim(showtimeId, List.of(high, low));

        List<String> outcomes = runTogether(List.of(ascending, descending));

        assertEquals(0, count(outcomes, "DEADLOCK"),
                "a deadlock means the locks were not taken in a consistent order");
        assertEquals(1, count(outcomes, "WON"),
                "exactly one request should get both seats");
        assertEquals(1, count(outcomes, "LOST"),
                "the other should be told the seats have gone, not deadlocked");
    }

    /**
     * All or nothing. One of two seats is held, so the claim fails, and the free one must still be
     * free. A 409 alone does not prove the request wrote nothing.
     */
    @Test
    @DisplayName("a claim that loses one seat claims none of them")
    void partialFailureClaimsNothing() {
        List<Target> pair = availableSeatsInOneShowtime(2);
        long showtimeId = pair.getFirst().showtimeId();
        long free = pair.get(0).seatId();
        long taken = pair.get(1).seatId();

        holds.claim(showtimeId, List.of(taken), null);

        SeatsUnavailableException thrown = assertThrows(SeatsUnavailableException.class,
                () -> holds.claim(showtimeId, List.of(free, taken), null));

        assertEquals(0, liveHolds(showtimeId, free),
                "the seat that was available must not have been claimed");

        @SuppressWarnings("unchecked")
        List<UnavailableSeat> lost =
                (List<UnavailableSeat>) thrown.getExtras().get("unavailableSeats");

        assertEquals(1, lost.size(), "only the taken seat should be reported");
        assertEquals(taken, lost.getFirst().seatId(),
                "the reported seat should be the one that was already held");
    }

    /**
     * The happy path, and the only proof the element collection writes rows: hold_seat is counted
     * directly.
     */
    @Test
    @DisplayName("a three seat claim writes one hold with three seats")
    void multiSeatClaimPersistsEverySeat() {
        List<Target> three = availableSeatsInOneShowtime(3);
        long showtimeId = three.getFirst().showtimeId();
        List<Long> seatIds = three.stream().map(Target::seatId).toList();

        HoldResponse hold = holds.claim(showtimeId, seatIds, null);

        assertEquals(3, hold.seats().size(), "the response should list three seats");
        assertEquals(
                hold.seats().stream().mapToInt(seat -> seat.priceMinor()).sum(),
                hold.totalMinor(),
                "the total should be the sum of the seat prices");
        assertEquals(3, holdSeatRows(hold.holdId()),
                "hold_seat should contain one row per seat");
    }
    /**
     * A client that retries after missing the first response gets the original booking, not a 409.
     */
    @Test
    @DisplayName("confirming twice with one idempotency key returns the same booking")
    void idempotentReplay() {
        Target target = someAvailableSeat();
        HoldResponse hold = holds.claim(target.showtimeId(), List.of(target.seatId()), null);
        String key = "replay-" + UUID.randomUUID();

        BookingResponse first = idempotent.confirm(hold.holdId(), key, null, GUEST_EMAIL);
        BookingResponse second = idempotent.confirm(hold.holdId(), key, null, GUEST_EMAIL);

        assertEquals(first.bookingReference(), second.bookingReference(),
                "the retry should return the original booking");
        assertEquals(1, bookedSeats(target.showtimeId(), target.seatId()),
                "the retry must not create a second booking");
    }

    /**
     * Without the key the second confirmation is a 409. Pinned next to the replay test as the
     * behaviour the key improves on.
     */
    @Test
    @DisplayName("confirming twice without a key is still a conflict")
    void withoutKeyStillConflicts() {
        Target target = someAvailableSeat();
        HoldResponse hold = holds.claim(target.showtimeId(), List.of(target.seatId()), null);

        idempotent.confirm(hold.holdId(), null, null, GUEST_EMAIL);

        assertThrows(HoldAlreadyConvertedException.class,
                () -> idempotent.confirm(hold.holdId(), null, null, GUEST_EMAIL));
    }

    /**
     * A key reused for a different hold is a client bug, so it is reported and not replayed.
     */
    @Test
    @DisplayName("reusing a key for a different hold is rejected")
    void keyReuseRejected() {
        List<Target> pair = availableSeatsInOneShowtime(2);
        long showtimeId = pair.getFirst().showtimeId();

        HoldResponse first = holds.claim(showtimeId, List.of(pair.get(0).seatId()), null);
        HoldResponse second = holds.claim(showtimeId, List.of(pair.get(1).seatId()), null);

        String key = "reuse-" + UUID.randomUUID();
        idempotent.confirm(first.holdId(), key, null, GUEST_EMAIL);

        assertThrows(IdempotencyKeyReusedException.class,
                () -> idempotent.confirm(second.holdId(), key, null, GUEST_EMAIL));
    }

    /**
     * Two simultaneous retries must not both do the work: one proceeds and the other replays or is
     * told the first is in flight. Which branch wins depends on timing, so the assertion is on what
     * cannot happen: two different references.
     */
    @Test
    @DisplayName("two simultaneous confirmations with one key never produce two bookings")
    void idempotentConfirmRace() throws Exception {
        Target target = someAvailableSeat();
        HoldResponse hold = holds.claim(target.showtimeId(), List.of(target.seatId()), null);
        String key = "race-" + UUID.randomUUID();

        List<String> outcomes = runTogether(2, () -> {
            try {
                return idempotent.confirm(hold.holdId(), key, null, GUEST_EMAIL).bookingReference();
            } catch (IdempotencyKeyInProgressException e) {
                return "IN_PROGRESS";
            }
        });

        long distinctReferences = outcomes.stream()
                .filter(outcome -> outcome.startsWith("SB-"))
                .distinct()
                .count();

        assertTrue(distinctReferences <= 1,
                "two different booking references means the key did not serialise them: " + outcomes);
        assertEquals(1, bookedSeats(target.showtimeId(), target.seatId()),
                "the database should contain exactly one booked seat");
    }


    private String attemptClaim(long showtimeId, List<Long> seatIds) {
        try {
            holds.claim(showtimeId, seatIds, null);
            return "WON";
        } catch (SeatsUnavailableException e) {
            return "LOST";
        } catch (CannotAcquireLockException e) {
            // Caught and named, so a failure reads as "deadlocked" and not a stack trace.
            return "DEADLOCK";
        }
    }

    /**
     * Runs the same task on n threads released together. The barrier matters: without it the
     * threads may never overlap and the test proves nothing.
     */
    private <T> List<T> runTogether(int n, Callable<T> task) throws Exception {
        return runTogether(Collections.nCopies(n, task));
    }

    /**
     * Different tasks on one start line, for races between unlike requests.
     */
    private <T> List<T> runTogether(List<Callable<T>> tasks) throws Exception {
        CyclicBarrier startLine = new CyclicBarrier(tasks.size());
        ExecutorService pool = Executors.newFixedThreadPool(tasks.size());
        try {
            List<Future<T>> futures = new ArrayList<>();
            for (Callable<T> task : tasks) {
                futures.add(pool.submit(() -> {
                    startLine.await(10, TimeUnit.SECONDS);
                    return task.call();
                }));
            }
            List<T> results = new ArrayList<>();
            for (Future<T> future : futures) {
                // get() rethrows anything not caught above, so an unexpected failure fails loudly
                // instead of counting as a loss.
                results.add(future.get(30, TimeUnit.SECONDS));
            }
            return results;
        } finally {
            pool.shutdownNow();
        }
    }

    private record Target(long showtimeId, long seatId) {
    }

    private Target someAvailableSeat() {
        return jdbc.sql("""
                         SELECT sa.showtime_id, sa.seat_id
                                                FROM seat_availability sa
                                                JOIN showtime st ON st.id = sa.showtime_id
                                                WHERE sa.status = 'AVAILABLE'
                                                  AND st.starts_at > now()
                                                LIMIT 1
                        """)
                .query((rs, rowNum) -> new Target(
                        rs.getLong("showtime_id"), rs.getLong("seat_id")))
                .single();
    }

    /**
     * Several available seats in one showtime, ordered by id, so a test can ask in ascending or
     * descending order. The subquery picks a showtime with enough free seats.
     */
    /**
     * N consecutive free seats in one row. The CTE is the gaps-and-islands trick: seat_number minus
     * row_number() is constant across a run, so grouping by it groups by run, and HAVING keeps runs
     * long enough. Each call gets a fresh run because held seats drop out of the view.
     */
    private List<Target> availableSeatsInOneShowtime(int howMany) {
        List<Long> seatIds = jdbc.sql("""
                                                WITH runs AS (
                                                                                   SELECT sa.showtime_id,
                                                                                          sa.row_label,
                                                                                          sa.seat_id,
                                                                                          sa.seat_number,
                                                                                          sa.seat_number - row_number() OVER (
                                                                                              PARTITION BY sa.showtime_id, sa.row_label
                                                                                              ORDER BY sa.seat_number) AS run_key
                                                                                   FROM seat_availability sa
                                                                                   JOIN showtime st ON st.id = sa.showtime_id
                                                                                   WHERE sa.status = 'AVAILABLE'
                                                                                     AND st.starts_at > now())
                        SELECT array_agg(seat_id ORDER BY seat_number) AS seat_ids
                        FROM runs
                        GROUP BY showtime_id, row_label, run_key
                        HAVING count(*) >= :howMany
                        ORDER BY min(showtime_id), min(row_label), min(seat_number)
                        LIMIT 1
                        """)
                .param("howMany", howMany)
                .query((rs, rowNum) ->
                        Arrays.asList((Long[]) rs.getArray("seat_ids").getArray()))
                .single();

        long showtimeId = showtimeOf(seatIds.getFirst());
        return seatIds.stream()
                .limit(howMany)
                .map(seatId -> new Target(showtimeId, seatId))
                .toList();
    }

    /**
     * The run query groups by showtime, so every seat in it shares this one.
     */
    private long showtimeOf(long seatId) {
        return jdbc.sql("""
                                               SELECT sa.showtime_id
                                                       FROM seat_availability sa
                                                       JOIN showtime st ON st.id = sa.showtime_id
                                                       WHERE sa.seat_id = :seatId
                                                         AND sa.status  = 'AVAILABLE'
                                                         AND st.starts_at > now()
                                                       ORDER BY sa.showtime_id
                                                       LIMIT 1
                        """)
                .param("seatId", seatId)
                .query(Long.class)
                .single();
    }

    /**
     * Live holds covering one seat, via the child table.
     */
    private int liveHolds(long showtimeId, long seatId) {
        return jdbc.sql("""
                        SELECT count(*)
                        FROM seat_hold h
                        JOIN hold_seat hs ON hs.hold_id = h.id
                        WHERE hs.showtime_id = :showtimeId
                          AND hs.seat_id     = :seatId
                          AND h.booked_at    IS NULL
                          AND h.released_at  IS NULL
                          AND h.expires_at   > now()
                        """)
                .param("showtimeId", showtimeId)
                .param("seatId", seatId)
                .query(Integer.class).single();
    }

    private int bookedSeats(long showtimeId, long seatId) {
        return jdbc.sql("""
                        SELECT count(*) FROM booking_seat
                        WHERE showtime_id = :showtimeId AND seat_id = :seatId
                        """)
                .param("showtimeId", showtimeId)
                .param("seatId", seatId)
                .query(Integer.class).single();
    }

    private int holdSeatRows(UUID holdId) {
        return jdbc.sql("SELECT count(*) FROM hold_seat WHERE hold_id = :holdId")
                .param("holdId", holdId)
                .query(Integer.class).single();
    }

    private static long count(List<String> outcomes, String outcome) {
        return outcomes.stream().filter(outcome::equals).count();
    }

}

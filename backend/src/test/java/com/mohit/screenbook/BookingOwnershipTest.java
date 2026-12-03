package com.mohit.screenbook;

import com.mohit.screenbook.auth.AuthService;
import com.mohit.screenbook.auth.SignupRequest;
import com.mohit.screenbook.booking.BookingResponse;
import com.mohit.screenbook.booking.BookingService;
import com.mohit.screenbook.booking.IdempotentBookings;
import com.mohit.screenbook.common.IdempotencyKeyReusedException;
import com.mohit.screenbook.hold.HoldResponse;
import com.mohit.screenbook.hold.HoldService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import com.mohit.screenbook.common.ValidationFailedException;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Who a booking belongs to and who can see it. Not @Transactional, like ConcurrencyTest: a rollback
 * would hide whether anything was written. Each test takes a fresh seat from the availability view.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@ActiveProfiles("test")
class BookingOwnershipTest {

    private static final String PASSWORD = "correct horse battery";

    @Autowired
    AuthService auth;

    @Autowired
    HoldService holds;

    @Autowired
    BookingService bookings;

    @Autowired
    IdempotentBookings idempotent;

    @Autowired
    JdbcClient jdbc;

    /**
     * Holds as a guest and confirms as a member: ownership is settled at commit, not while
     * browsing.
     */
    @Test
    @DisplayName("a booking confirmed while signed in appears in my bookings")
    void signedInBookingIsMine() {
        AuthService.Session session = signUp(freshEmail());
        UUID userId = session.user().getId();

        BookingResponse booked = bookAs(userId, session.user().getEmail());

        List<BookingResponse> mine = bookings.upcomingForUser(userId);

        // Exactly one, not "contains": the account is new, so anything else means the query matches
        // rows it should not.
        assertEquals(1, mine.size(), "a new account should see exactly its one booking");
        assertEquals(booked.bookingReference(), mine.getFirst().bookingReference());
    }

    /**
     * The security decision behind matching on user_id alone: booking.email is unverified, so
     * matching on it would give a stranger's history to anyone who signs up with that address.
     */
    @Test
    @DisplayName("a guest booking with my exact address is still not mine")
    void guestBookingWithMatchingEmailIsNotMine() {
        String email = freshEmail();
        AuthService.Session session = signUp(email);
        UUID userId = session.user().getId();

        // Typed in a different case on purpose, so the exclusion has to survive normalisation and
        // not pass because two strings differ.
        BookingResponse guest = bookAs(null, email.toUpperCase());

        // The premise, asserted not assumed: without it, a booking that silently failed to write
        // would make this test green.
        assertNotNull(bookings.find(guest.bookingReference()),
                "the guest booking should exist");
        assertEquals(session.user().getEmail(), storedEmail(guest.bookingReference()),
                "and should carry the same address as the account");

        assertTrue(bookings.upcomingForUser(userId).isEmpty()
                        && bookings.pastForUser(userId).isEmpty(),
                "an unverified address must not pull a stranger's booking into my history");
    }

    /**
     * The idempotency hash covers holdId, userId and email. Without the user in it, this call would
     * take the replay path and give user A's booking to user B.
     */
    @Test
    @DisplayName("the same key with a different user is reuse, not a replay")
    void sameKeyDifferentUserIsReuse() {
        UUID userA = signUp(freshEmail()).user().getId();
        UUID userB = signUp(freshEmail()).user().getId();

        UUID holdId = guestHold();
        String key = "cross-user-" + UUID.randomUUID();

        idempotent.confirm(holdId, key, userA, null);

        // Same hold, so the user is the only thing that changed. Nothing reaches the database on
        // this call.
        assertThrows(IdempotencyKeyReusedException.class,
                () -> idempotent.confirm(holdId, key, userB, null),
                "a key tied to another account must be refused, never replayed");
    }

    /**
     * A booking needs an owner or an address. The refusal happens before anything is written, so
     * the same hold is still good once an address is supplied.
     */
    @Test
    @DisplayName("a booking with no account and no address is refused before anything is written")
    void guestBookingNeedsAnEmail() {
        UUID holdId = guestHold();

        assertThrows(ValidationFailedException.class,
                () -> bookings.confirm(holdId, null, null));
        assertThrows(ValidationFailedException.class,
                () -> bookings.confirm(holdId, null, "   "));

        assertNotNull(bookings.confirm(holdId, null, freshEmail()));
    }


    /**
     * The boundary is the screening's start, so a booking moves between lists when it passes. Both
     * lists are asserted on both sides, since "upcoming has it" alone passes if upcoming returns
     * everything.
     */
    @Test
    @DisplayName("a booking is upcoming until its screening starts, then past")
    void bookingMovesFromUpcomingToPast() {
        AuthService.Session session = signUp(freshEmail());
        UUID userId = session.user().getId();
        BookingResponse booked = bookAs(userId, session.user().getEmail());
        OffsetDateTime original = startOf(booked.showtimeId());

        try {
            // The premise: someAvailableSeat only offers future screenings. The account is new, so
            // the lists are exact.
            assertEquals(List.of(booked.bookingReference()),
                    references(bookings.upcomingForUser(userId)));
            assertTrue(bookings.pastForUser(userId).isEmpty(),
                    "a screening in the future is not past");

            startsInHours(booked.showtimeId(), -2);

            assertTrue(bookings.upcomingForUser(userId).isEmpty(),
                    "a screening that has started is not upcoming");
            assertEquals(List.of(booked.bookingReference()),
                    references(bookings.pastForUser(userId)));
        } finally {
            putBack(booked.showtimeId(), original);
        }
    }

    /**
     * Upcoming is soonest first, past is most recent first. The times are chosen so neither matches
     * booked_at order, so a wrong ordering column fails.
     */
    @Test
    @DisplayName("upcoming is soonest first and past is most recent first")
    void eachListIsInTheOrderItsReaderWants() {
        AuthService.Session session = signUp(freshEmail());
        UUID userId = session.user().getId();
        String email = session.user().getEmail();

        BookingResponse first = bookAs(userId, email);
        BookingResponse second = bookElsewhere(userId, email, first.showtimeId());
        OffsetDateTime firstOriginal = startOf(first.showtimeId());
        OffsetDateTime secondOriginal = startOf(second.showtimeId());

        try {
            // first is the sooner screening, so soonest first gives [first, second] where newest
            // booking first would give [second, first].
            startsInHours(first.showtimeId(), 24);
            startsInHours(second.showtimeId(), 48);
            assertEquals(List.of(first.bookingReference(), second.bookingReference()),
                    references(bookings.upcomingForUser(userId)));

            // first is now the more recent past screening, so most recent first gives [first,
            // second] again.
            startsInHours(first.showtimeId(), -24);
            startsInHours(second.showtimeId(), -48);
            assertEquals(List.of(first.bookingReference(), second.bookingReference()),
                    references(bookings.pastForUser(userId)));
        } finally {
            putBack(first.showtimeId(), firstOriginal);
            putBack(second.showtimeId(), secondOriginal);
        }
    }


    private String freshEmail() {
        return "owner-" + UUID.randomUUID() + "@example.com";
    }

    private AuthService.Session signUp(String email) {
        return auth.signUp(new SignupRequest(email, PASSWORD, "Test User"));
    }

    /**
     * A guest hold on a fresh seat. Ownership is applied at confirm.
     */
    private UUID guestHold() {
        Target target = someAvailableSeat();
        HoldResponse hold = holds.claim(target.showtimeId(), List.of(target.seatId()), null);
        return hold.holdId();
    }

    private BookingResponse bookAs(UUID userId, String email) {
        return bookings.confirm(guestHold(), userId, email);
    }

    /**
     * Read from the column, because BookingResponse does not expose the address.
     */
    private String storedEmail(String reference) {
        return jdbc.sql("SELECT email FROM booking WHERE reference = :reference")
                .param("reference", reference)
                .query(String.class)
                .single();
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
     * Books on a different screening, so the two bookings' order can be told apart.
     */
    private BookingResponse bookElsewhere(UUID userId, String email, long notShowtimeId) {
        Target target = jdbc.sql("""
                        SELECT sa.showtime_id, sa.seat_id
                        FROM seat_availability sa
                        JOIN showtime st ON st.id = sa.showtime_id
                        WHERE sa.status = 'AVAILABLE'
                          AND st.starts_at > now()
                          AND sa.showtime_id <> :showtimeId
                        LIMIT 1
                        """)
                .param("showtimeId", notShowtimeId)
                .query((rs, rowNum) -> new Target(
                        rs.getLong("showtime_id"), rs.getLong("seat_id")))
                .single();

        HoldResponse hold = holds.claim(target.showtimeId(), List.of(target.seatId()), null);
        return bookings.confirm(hold.holdId(), userId, email);
    }

    private OffsetDateTime startOf(long showtimeId) {
        return jdbc.sql("SELECT starts_at FROM showtime WHERE id = :id")
                .param("id", showtimeId)
                .query((rs, rowNum) -> rs.getObject("starts_at", OffsetDateTime.class))
                .single();
    }

    /**
     * Moves a screening to now plus the given hours, in SQL, as PasswordResetTest does. Tests
     * restore the time afterwards.
     */
    private void startsInHours(long showtimeId, int hours) {
        jdbc.sql("""
                        UPDATE showtime
                        SET starts_at = now() + make_interval(hours => :hours)
                        WHERE id = :id
                        """)
                .param("hours", hours)
                .param("id", showtimeId)
                .update();
    }

    private void putBack(long showtimeId, OffsetDateTime startsAt) {
        jdbc.sql("UPDATE showtime SET starts_at = :startsAt WHERE id = :id")
                .param("startsAt", startsAt)
                .param("id", showtimeId)
                .update();
    }

    private static List<String> references(List<BookingResponse> list) {
        return list.stream().map(BookingResponse::bookingReference).toList();
    }
}

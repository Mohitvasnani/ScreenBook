package com.mohit.screenbook.booking;

import com.mohit.screenbook.catalogue.SeatMapQuery;
import com.mohit.screenbook.catalogue.SeatView;
import com.mohit.screenbook.common.HoldAlreadyConvertedException;
import com.mohit.screenbook.common.HoldExpiredException;
import com.mohit.screenbook.common.NotFoundException;
import com.mohit.screenbook.hold.HoldSeat;
import com.mohit.screenbook.hold.SeatHold;
import com.mohit.screenbook.hold.SeatHoldRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.mohit.screenbook.common.ValidationFailedException;
import java.time.Clock;
import com.mohit.screenbook.common.Emails;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;

@Service
public class BookingService {

    private final SeatHoldRepository holds;
    private final SeatMapQuery seatMap;
    private final BookingRepository bookings;
    private final BookingQuery bookingQuery;
    private final Clock clock;
    private final ApplicationEventPublisher events;

    BookingService(SeatHoldRepository holds, SeatMapQuery seatMap,
                   BookingRepository bookings, BookingQuery bookingQuery, Clock clock,
                   ApplicationEventPublisher events) {
        this.holds = holds;
        this.seatMap = seatMap;
        this.bookings = bookings;
        this.bookingQuery = bookingQuery;
        this.clock = clock;
        this.events = events;
    }

    /**
     * Converts a hold into a booking, every seat or none. The state check is the readable rule, not
     * the safety. Two requests can both read an ACTIVE hold; @Version on the hold makes the second
     * UPDATE affect zero rows and lose. Ownership is decided here: whoever is signed in at the
     * moment of commit owns it, even if they held as a guest.
     */
    @Transactional
    public BookingResponse confirm(UUID holdId, UUID userId, String email) {
                // No account and no address leaves a booking nobody can be told about. Checked
                // first so a refused request touches nothing, and in the service so no caller can
                // skip it.
        if (userId == null && Emails.normalise(email) == null) {
            throw new ValidationFailedException(
                    "An email address is required to book without an account.");
        }
        SeatHold hold = holds.findById(holdId)
                .orElseThrow(() -> new NotFoundException(
                        "No hold with id %s.".formatted(holdId)));

        Instant now = clock.instant();
        SeatHold.State state = hold.stateAt(now);
        if (state == SeatHold.State.CONVERTED) {
            throw new HoldAlreadyConvertedException(
                    "That hold has already been converted into a booking.");
        }
        if (state != SeatHold.State.ACTIVE) {
            throw new HoldExpiredException();
        }

        // Read inside this transaction: the seats are lazy and open-in-view is off.
        List<Long> seatIds = hold.getSeats().stream()
                .map(HoldSeat::getSeatId)
                .sorted()
                .toList();

        List<SeatView> rows = seatMap.seatsByIds(hold.getShowtimeId(), seatIds);
        if (rows.size() != seatIds.size()) {
            throw new IllegalStateException(
                    "Hold %s references seats that do not exist".formatted(holdId));
        }

               // Prices come off the hold, never the seat map, whose price moves with occupancy.
               // Re-reading would charge a number the customer never saw.
        Map<Long, Integer> prices = hold.getSeats().stream()
                .collect(Collectors.toMap(HoldSeat::getSeatId, HoldSeat::getPriceMinor));

        hold.markBooked(now);

        Booking booking = Booking.of(
                hold.getId(), hold.getShowtimeId(),
                prices, rows.getFirst().currency(),
                BookingReference.generate(), userId, email, now);

        try {
            // saveAndFlush so the exceptions below can be caught here; plain save would defer to
            // commit.
            holds.saveAndFlush(hold);
            bookings.saveAndFlush(booking);
        } catch (OptimisticLockingFailureException e) {
            throw new HoldAlreadyConvertedException(
                    "That hold has already been converted into a booking.");
        } catch (DataIntegrityViolationException e) {
            // UNIQUE (hold_id) or UNIQUE (showtime_id, seat_id). Reaching here means the version
            // check was bypassed and the database saved us.
            throw new HoldAlreadyConvertedException(
                    "That hold has already been converted into a booking.");
        }

        // Published inside the transaction, delivered after commit.
        events.publishEvent(new BookingConfirmed(booking.getReference(), userId, email));

        return bookingQuery.byReference(booking.getReference());
    }

    @Transactional(readOnly = true)
    public BookingResponse find(String reference) {
        return bookingQuery.byReference(reference);
    }

    /**
     * Screenings not yet started, soonest first.
     */
    @Transactional(readOnly = true)
    public List<BookingResponse> upcomingForUser(UUID userId) {
        return bookingQuery.upcomingForUser(userId);
    }

    /**
     * Screenings already started, most recent first.
     */
    @Transactional(readOnly = true)
    public List<BookingResponse> pastForUser(UUID userId) {
        return bookingQuery.pastForUser(userId);
    }
}
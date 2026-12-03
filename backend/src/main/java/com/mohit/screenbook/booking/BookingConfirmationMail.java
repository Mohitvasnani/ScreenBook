package com.mohit.screenbook.booking;

import com.mohit.screenbook.auth.AppUser;
import com.mohit.screenbook.auth.AppUserRepository;
import com.mohit.screenbook.common.Emails;
import com.mohit.screenbook.mail.BookingConfirmation;
import com.mohit.screenbook.mail.Mailer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Sends the confirmation after the booking commits. @TransactionalEventListener fires only after
 * commit, so nobody is mailed about a rolled-back booking. @Async keeps a slow provider off the
 * 201. Failures are logged and the booking stands. A crash between commit and send is still open;
 * an outbox table would close it.
 */
@Component
public class BookingConfirmationMail {

    private static final Logger log = LoggerFactory.getLogger(BookingConfirmationMail.class);

    private final BookingQuery bookings;
    private final AppUserRepository users;
    private final Mailer mailer;
    private final String linkBase;

    BookingConfirmationMail(BookingQuery bookings, AppUserRepository users, Mailer mailer,
                            @Value("${screenbook.booking.link-base}") String linkBase) {
        this.bookings = bookings;
        this.users = users;
        this.mailer = mailer;
        this.linkBase = linkBase;
    }

    @Async
    @TransactionalEventListener
    public void send(BookingConfirmed event) {
        try {
            String to = recipient(event);
            if (to == null) {
                log.warn("No address for booking {}, confirmation not sent", event.reference());
                return;
            }

            BookingResponse booking = bookings.byReference(event.reference());
            BookingQuery.Venue venue = bookings.venueOf(booking.showtimeId());

            mailer.sendBookingConfirmation(to, new BookingConfirmation(
                    booking.bookingReference(),
                    "%s/%s".formatted(linkBase, booking.bookingReference()),
                    booking.filmTitle(),
                    venue.cinemaName(),
                    booking.startsAt().atZone(venue.zone()),
                    booking.seats().stream()
                            .map(seat -> seat.rowLabel() + seat.seatNumber())
                            .toList(),
                    booking.totalPaidMinor(),
                    booking.currency()));
        } catch (RuntimeException e) {
            log.warn("Confirmation mail for booking {} was not sent", event.reference(), e);
        }
    }

    // The address typed at checkout, else the account's.
    private String recipient(BookingConfirmed event) {
        String typed = Emails.normalise(event.email());
        if (typed != null) {
            return typed;
        }
        if (event.userId() == null) {
            return null;
        }
        return users.findById(event.userId()).map(AppUser::getEmail).orElse(null);
    }
}
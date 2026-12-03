package com.mohit.screenbook.mail;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Prints the link instead of sending it, so a fresh clone runs the whole reset flow with no
 * account. matchIfMissing = true is deliberate: defaulting to a real provider would send mail from
 * a developer's laptop. The cost is a production deploy that quietly sends nothing, which is why
 * the property is listed in docs/environment.md.
 */
@Component
@ConditionalOnProperty(name = "screenbook.mail.provider", havingValue = "log",
        matchIfMissing = true)
public class LoggingMailer implements Mailer {

    private static final Logger log = LoggerFactory.getLogger(LoggingMailer.class);

    @Override
    public void sendPasswordReset(String toEmail, String resetLink) {
        log.info("Password reset for {}: {}", toEmail, resetLink);
    }

    @Override
    public void sendBookingConfirmation(String toEmail, BookingConfirmation booking) {
        log.info("Booking {} confirmed to {}: {}", booking.reference(), toEmail, booking.link());
    }
}
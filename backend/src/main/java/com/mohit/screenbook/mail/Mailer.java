package com.mohit.screenbook.mail;

/**
 * Sending email behind one method per message type, so the copy lives with whatever sends it and
 * callers stay a flow. The interface lets the reset flow be tested with no network.
 */
public interface Mailer {

    void sendPasswordReset(String toEmail, String resetLink);

    /**
     * Throws if the provider refuses. The caller decides what that means.
     */
    void sendBookingConfirmation(String toEmail, BookingConfirmation booking);
}
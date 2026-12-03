package com.mohit.screenbook.booking;

import java.security.SecureRandom;

/**
 * Codes meant to be read aloud: no 0, 1, I, L, O or U. The booking table has a CHECK on this exact
 * shape, so drift fails at the database. 30^6 is 729 million, so a UNIQUE collision is not worth a
 * retry.
 */
final class BookingReference {

    private static final String ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
    private static final int LENGTH = 6;
    private static final SecureRandom RANDOM = new SecureRandom();

    static String generate() {
        StringBuilder code = new StringBuilder("SB-");
        for (int i = 0; i < LENGTH; i++) {
            code.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return code.toString();
    }

    private BookingReference() {
    }
}
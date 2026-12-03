package com.mohit.screenbook.hold;

/**
 * The states the API reports. SeatHold.State's RELEASED maps to EXPIRED: to a client the outcome is
 * identical.
 */
public enum HoldStatus {
    ACTIVE, EXPIRED, CONVERTED
}
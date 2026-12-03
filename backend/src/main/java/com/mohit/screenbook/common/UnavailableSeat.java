package com.mohit.screenbook.common;

/**
 * One requested seat that could not be claimed, with its current state, so the client can flip it
 * in place. status is a String because SeatStatus lives in catalogue, which depends on this
 * package.
 */
public record UnavailableSeat(long seatId, String rowLabel, int seatNumber, String status) {
}
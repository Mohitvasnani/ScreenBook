package com.mohit.screenbook.booking;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

/**
 * Write side only. Reads are a four-table join and go through BookingQuery.
 */
public interface BookingRepository extends JpaRepository<Booking, UUID> {
}

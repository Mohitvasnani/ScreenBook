package com.mohit.screenbook.auth;

import com.mohit.screenbook.booking.BookingResponse;
import com.mohit.screenbook.booking.BookingService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Everything under /api/me requires a credential, so the Jwt is never null. Only the subject is
 * read from the token; the profile comes from the database so a changed name is correct
 * immediately.
 */
@RestController
@RequestMapping("/api/me")
public class MeController {

    private final AuthService auth;
    private final BookingService bookings;

    MeController(AuthService auth, BookingService bookings) {
        this.auth = auth;
        this.bookings = bookings;
    }

    @GetMapping
    public MeResponse me(@AuthenticationPrincipal Jwt jwt) {
        return auth.me(userId(jwt));
    }

    /**
     * Not started yet, soonest first. Guest bookings never appear.
     */
    @GetMapping("/bookings/upcoming")
    public List<BookingResponse> upcomingBookings(@AuthenticationPrincipal Jwt jwt) {
        return bookings.upcomingForUser(userId(jwt));
    }

    /**
     * Already started, most recent first.
     */
    @GetMapping("/bookings/past")
    public List<BookingResponse> pastBookings(@AuthenticationPrincipal Jwt jwt) {
        return bookings.pastForUser(userId(jwt));
    }
    private static UUID userId(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}

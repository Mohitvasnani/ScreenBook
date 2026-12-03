package com.mohit.screenbook.auth;

import org.springframework.boot.web.server.Cookie.SameSite;
import org.springframework.http.ResponseCookie;

import java.time.Duration;

/**
 * Cookie attributes in one place, because they are the security boundary and separate copies is how
 * one loses Secure.
 */
public final class AuthCookies {

    public static final String ACCESS = "sb_access";
    public static final String REFRESH = "sb_refresh";

    private AuthCookies() {
    }

    /**
     * httpOnly so XSS cannot read it. SameSite=Lax blocks cross-site POSTs. Path is /api so page
     * requests to Next.js don't carry it.
     */
    public static ResponseCookie access(String token, Duration ttl, boolean secure) {
        return base(ACCESS, token, ttl, secure).path("/api").build();
    }

    /**
     * Scoped to the one endpoint that consumes it, so it is only on the wire when being exchanged.
     */
    public static ResponseCookie refresh(String token, Duration ttl, boolean secure) {
        return base(REFRESH, token, ttl, secure).path("/api/auth").build();
    }

    /**
     * Same attributes, zero age, or the browser keeps it.
     */
    public static ResponseCookie clearAccess(boolean secure) {
        return access("", Duration.ZERO, secure);
    }

    public static ResponseCookie clearRefresh(boolean secure) {
        return refresh("", Duration.ZERO, secure);
    }

    private static ResponseCookie.ResponseCookieBuilder base(
            String name, String value, Duration ttl, boolean secure) {
        return ResponseCookie.from(name, value)
                .httpOnly(true)
                // False only on http://localhost, where a Secure cookie would never be set.
                .secure(secure)
                .sameSite(SameSite.LAX.attributeValue())
                .maxAge(ttl);
    }
}
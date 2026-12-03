package com.mohit.screenbook.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Service;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/**
 * Mints the short-lived access token. The only extra claim is the subject, the user id. A token is
 * a credential, not a cache: anything copied into it can't be corrected until it expires. /api/me
 * reads the database instead.
 */
@Service
public class AccessTokens {

    private final JwtEncoder encoder;
    private final Clock clock;
    private final Duration ttl;

    AccessTokens(JwtEncoder encoder, Clock clock,
                 @Value("${screenbook.jwt.access-ttl-minutes}") long ttlMinutes) {
        this.encoder = encoder;
        this.clock = clock;
        this.ttl = Duration.ofMinutes(ttlMinutes);
    }

    public String mint(AppUser user) {
        Instant now = clock.instant();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer("screenbook")
                .issuedAt(now)
                .expiresAt(now.plus(ttl))
                .subject(user.getId().toString())
                .build();

        // The header is required. NimbusJwtEncoder defaults to RS256, then fails to find an RSA key
        // for a symmetric secret. Naming HS256 also pairs with the decoder's macAlgorithm.
        JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();

        return encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }

    public Duration ttl() {
        return ttl;
    }
}
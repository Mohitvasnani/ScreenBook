package com.mohit.screenbook.auth;

import com.nimbusds.jose.jwk.source.ImmutableSecret;
import jakarta.servlet.http.Cookie;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    private final SecretKey signingKey;

    SecurityConfig(@Value("${screenbook.jwt.secret}") String secret) {
        byte[] bytes = secret.getBytes(StandardCharsets.UTF_8);
        // HMAC-SHA256 needs a key at least as long as its output. A shorter one quietly weakens
        // every token, so fail at startup.
        if (bytes.length < 32) {
            throw new IllegalStateException(
                    "screenbook.jwt.secret must be at least 32 bytes; got " + bytes.length);
        }
        this.signingKey = new SecretKeySpec(bytes, "HmacSHA256");
    }

    /**
     * Strength 10, not 12. Each step doubles the work and 12 costs several hundred ms per login on
     * Render's free tier. 10 is the Spring default and still far from cheap to crack.
     */
    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(10);
    }

    @Bean
    JwtEncoder jwtEncoder() {
        return new NimbusJwtEncoder(new ImmutableSecret<>(signingKey));
    }

    @Bean
    JwtDecoder jwtDecoder() {
        return NimbusJwtDecoder.withSecretKey(signingKey)
                .macAlgorithm(MacAlgorithm.HS256)
                .build();
    }

    /**
     * The one custom piece. The resource server reads bearer tokens from the Authorization header;
     * this points it at the cookie, so the token stays httpOnly and the framework still does
     * signature, expiry and SecurityContext. Returning null means anonymous, which is what allows
     * guest checkout.
     */
    @Bean
    BearerTokenResolver cookieTokenResolver() {
        return request -> {
                        // Auth endpoints never need the access token, and an expired one is
                        // rejected before the controller, which would block the refresh that
                        // replaces it.
            if (request.getRequestURI().startsWith("/api/auth/")) return null;
            Cookie[] cookies = request.getCookies();
            if (cookies == null) return null;
            for (Cookie cookie : cookies) {
                if (AuthCookies.ACCESS.equals(cookie.getName()) && !cookie.getValue().isBlank()) {
                    return cookie.getValue();
                }
            }
            return null;
        };
    }

    @Bean
    SecurityFilterChain apiSecurity(HttpSecurity http, BearerTokenResolver resolver)
            throws Exception {

        // Opts out of deferred CSRF token loading: a separated frontend needs the cookie from the
        // first response.
        CsrfTokenRequestAttributeHandler csrfHandler = new CsrfTokenRequestAttributeHandler();
        csrfHandler.setCsrfRequestAttributeName(null);

        http
                .authorizeHttpRequests(auth -> auth
                        // The only endpoints that need a credential. Everything else works signed
                        // in or not.
                        .requestMatchers("/api/me/**").authenticated()
                        .anyRequest().permitAll())

                .oauth2ResourceServer(oauth -> oauth
                        .bearerTokenResolver(resolver)
                        .jwt(Customizer.withDefaults()))

                .csrf(csrf -> csrf
                        // withHttpOnlyFalse because the frontend reads this and echoes it in a
                        // header. A CSRF token is secret from other origins, not from the page.
                        .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                        .csrfTokenRequestHandler(csrfHandler)
                        .ignoringRequestMatchers(
                                // Booking endpoints behave the same with or without a session, so
                                // there is nothing to forge. Leaving them open also keeps Swagger
                                // and curl usable against the public demo, a deliberate trade.
                                "/api/showtimes/**", "/api/holds/**", "/api/bookings/**",   "/api/auth/signup", "/api/auth/login",
                                "/api/auth/forgot-password", "/api/auth/reset-password",
                                // Credentials are in the body, so there is no ambient authority to
                                // forge. The leftover risk is login CSRF, minor here. Refresh and
                                // logout stay protected because they ride on the cookie.
                                "/api/auth/signup", "/api/auth/login"))

                // No HttpSession. The access token carries identity and the refresh row is the only
                // server state, so no sticky sessions.
                .sessionManagement(session -> session
                        .sessionCreationPolicy(SessionCreationPolicy.STATELESS))

                // Both would add login pages and WWW-Authenticate prompts to a JSON API.
                .formLogin(form -> form.disable())
                .httpBasic(basic -> basic.disable());

        return http.build();
    }
}
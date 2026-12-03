package com.mohit.screenbook.common;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Not for this project's own frontend: Next.js rewrites /api to this service, so those calls are
 * same-origin. This is for the public API, so a browser client elsewhere can read showtimes and
 * book as a guest. Signing in cross-origin is deliberately impossible, see allowCredentials.
 * Origins come from config.
 */
@Configuration
public class CorsConfig implements WebMvcConfigurer {

    private final String[] allowedOrigins;

    CorsConfig(@Value("${screenbook.cors.allowed-origins}") String[] allowedOrigins) {
        this.allowedOrigins = allowedOrigins;
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                // Patterns rather than plain origins, so a Vercel preview wildcard is possible
                // later.
                .allowedOriginPatterns(allowedOrigins)
                // Only the methods in use.
                .allowedMethods("GET", "POST", "DELETE")
                .allowedHeaders("Content-Type", "Accept")
                // Cross-origin JavaScript cannot read Location unless exposed, and POST /api/holds
                // returns one.
                .exposedHeaders("Location")
                // No cookies cross-origin. A hold id is the capability for guest flows and travels
                // in the URL.
                .allowCredentials(false)
                // Cache the preflight.
                .maxAge(3600);
    }
}
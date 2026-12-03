package com.mohit.screenbook.catalogue;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.core.annotation.Order;
/**
 * Calls the seeder once at startup. Separate from ShowtimeSeeder so only this is conditional: tests
 * switch seeding off because it would create about a million seat rows. A failure propagates and
 * stops startup on purpose, because on Render the previous instance keeps serving, whereas a
 * swallowed failure would let the site quietly run out of screenings.
 */
@Component
@ConditionalOnProperty(name = "screenbook.seed.enabled", havingValue = "true")
@Order(2)
class ShowtimeSeedRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(ShowtimeSeedRunner.class);

    private final ShowtimeSeeder seeder;

    ShowtimeSeedRunner(ShowtimeSeeder seeder) {
        this.seeder = seeder;
    }

    @Override
    public void run(ApplicationArguments args) {
        ShowtimeSeeder.Result result = seeder.seed();
        log.info("Showtime seeder: {} screenings created, {} expired removed.",
                result.inserted(), result.pruned());
    }
}
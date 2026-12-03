package com.mohit.screenbook.catalogue;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * Builds missing rooms at startup, before the showtime seeder. Not conditional on
 * screenbook.seed.enabled, because rooms are structure and not volume. @Order matters: a screening
 * needs its screen to exist first.
 */
@Component
@Order(1)
class RoomSeedRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(RoomSeedRunner.class);

    private final RoomSeeder seeder;

    RoomSeedRunner(RoomSeeder seeder) {
        this.seeder = seeder;
    }

    @Override
    public void run(ApplicationArguments args) {
        RoomSeeder.Result result = seeder.seed();
        log.info("Room seeder: {} screens created, {} seats created.",
                result.screens(), result.seats());
    }
}
package com.mohit.screenbook;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@TestConfiguration(proxyBeanMethods = false)
class TestcontainersConfiguration {

    // postgis/postgis, not the official image, because V15 creates the postgis extension and the
    // official one lacks it; otherwise every test fails inside Flyway. asCompatibleSubstituteFor is
    // required: PostgreSQLContainer refuses an image not named "postgres" unless told it is a
    // substitute. 18-3.6-alpine keeps Postgres 18, matching Neon and docker-compose.
    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        return new PostgreSQLContainer(
                DockerImageName.parse("postgis/postgis:18-3.6-alpine")
                        .asCompatibleSubstituteFor("postgres"));
    }

}
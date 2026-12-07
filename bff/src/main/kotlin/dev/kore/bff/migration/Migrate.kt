package dev.kore.bff.migration

import kotlin.system.exitProcess
import org.flywaydb.core.Flyway

fun migrate(settings: MigrationSettings) {
    Flyway.configure()
        .dataSource(settings.url, settings.username, settings.password())
        .locations("classpath:db/migration")
        .table("schema_migrations")
        .configuration(
            mapOf(
                "flyway.postgresql.transactional.lock" to "false",
                "flyway.mixed" to "true",
            )
        )
        .load()
        .migrate()
}

fun main() {
    val settings =
        try {
            MigrationSettings.from(System::getenv)
        } catch (failure: IllegalStateException) {
            System.err.println(failure.message)
            exitProcess(1)
        }
    migrate(settings)
}

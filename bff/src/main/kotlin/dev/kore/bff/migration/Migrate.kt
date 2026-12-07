package dev.kore.bff.migration

import kotlin.system.exitProcess
import org.flywaydb.core.Flyway

class MigrationSettings(
    val url: String,
    val username: String,
    private val password: String,
) {
    fun password(): String = password

    override fun toString(): String =
        "MigrationSettings(url=$url, username=$username, password=***)"

    companion object {
        fun from(lookup: (String) -> String?): MigrationSettings {
            val host = required(lookup, "PGHOST")
            val port = required(lookup, "PGPORT")
            val database = required(lookup, "PGDATABASE")
            val user = required(lookup, "PGUSER")
            val password = required(lookup, "PGPASSWORD")
            val sslMode = required(lookup, "PGSSLMODE")
            return MigrationSettings(
                url = "jdbc:postgresql://$host:$port/$database?sslmode=$sslMode",
                username = user,
                password = password,
            )
        }

        private fun required(
            lookup: (String) -> String?,
            variable: String,
        ): String =
            lookup(variable)?.takeIf { it.isNotBlank() }
                ?: throw IllegalStateException(
                    "$variable is not set; the migrate command needs PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD and PGSSLMODE, which the platform Job sets"
                )
    }
}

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

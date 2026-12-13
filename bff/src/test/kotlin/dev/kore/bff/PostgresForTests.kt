package dev.kore.bff

import dev.kore.bff.migration.MigrationSettings
import dev.kore.bff.migration.POSTGRES_JDBC_SCHEME
import dev.kore.bff.migration.migrate
import java.sql.DriverManager
import java.util.concurrent.atomic.AtomicInteger
import org.testcontainers.postgresql.PostgreSQLContainer
import org.testcontainers.utility.DockerImageName

internal class TestDatabase(
    val url: String,
    val username: String,
    val password: String,
) {
    fun properties(): List<String> =
        listOf(
            "spring.datasource.url=$url",
            "spring.datasource.username=$username",
            "spring.datasource.password=$password",
        )
}

internal object PostgresForTests {
    private const val IMAGE =
        "ghcr.io/cloudnative-pg/postgresql:17.4@sha256:3c0ba08ea353c9705a755c113e4ae395be76553e0ed68076e5410cb09b9d17d9"

    private val container: PostgreSQLContainer by lazy {
        PostgreSQLContainer(DockerImageName.parse(IMAGE).asCompatibleSubstituteFor("postgres"))
            .apply { start() }
    }

    private val counter = AtomicInteger()

    fun emptyDatabase(): TestDatabase {
        val name = "bff_${counter.incrementAndGet()}"
        val host = "${container.host}:${container.firstMappedPort}"
        DriverManager.getConnection(
                "$POSTGRES_JDBC_SCHEME://$host/${container.databaseName}",
                container.username,
                container.password,
            )
            .use { connection ->
                connection.createStatement().use { it.executeUpdate("CREATE DATABASE $name") }
            }
        return TestDatabase(
            "$POSTGRES_JDBC_SCHEME://$host/$name",
            container.username,
            container.password,
        )
    }

    fun migratedDatabase(): TestDatabase {
        val database = emptyDatabase()
        migrate(MigrationSettings(database.url, database.username, database.password))
        return database
    }
}

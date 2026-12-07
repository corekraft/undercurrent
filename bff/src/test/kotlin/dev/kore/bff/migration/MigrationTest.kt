package dev.kore.bff.migration

import dev.kore.bff.PostgresForTests
import dev.kore.bff.TestDatabase
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.startApp
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.assertions.withClue
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContain
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldNotContain
import java.io.File
import java.sql.DriverManager
import java.sql.SQLException
import java.util.concurrent.Callable
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.springframework.core.io.ClassPathResource

private const val LOCK_NOT_AVAILABLE = "55P03"

private fun tableCount(
    database: TestDatabase,
    vararg tables: String,
): Int =
    DriverManager.getConnection(database.url, database.username, database.password).use { connection
        ->
        connection.createStatement().use { statement ->
            val names = tables.joinToString(",") { "'$it'" }
            statement
                .executeQuery(
                    "SELECT COUNT(*) FROM information_schema.tables WHERE table_name IN ($names)"
                )
                .use {
                    it.next()
                    it.getInt(1)
                }
        }
    }

private fun scalar(
    database: TestDatabase,
    sql: String,
): Int =
    DriverManager.getConnection(database.url, database.username, database.password).use { connection
        ->
        connection.createStatement().use { statement ->
            statement.executeQuery(sql).use {
                it.next()
                it.getInt(1)
            }
        }
    }

private fun rows(
    database: TestDatabase,
    sql: String,
): List<List<String>> =
    DriverManager.getConnection(database.url, database.username, database.password).use { connection
        ->
        connection.createStatement().use { statement ->
            statement.executeQuery(sql).use { results ->
                val columns = results.metaData.columnCount
                buildList {
                    while (results.next()) {
                        add((1..columns).map { results.getString(it) })
                    }
                }
            }
        }
    }

private fun createEventsTable(database: TestDatabase) {
    DriverManager.getConnection(database.url, database.username, database.password).use { connection
        ->
        connection.createStatement().use { statement ->
            statement.executeUpdate(File("../migrations/V3__create_events_table.sql").readText())
        }
    }
}

private fun migrationFiles(): List<File> =
    File("../migrations").listFiles { file -> file.name.endsWith(".sql") }!!.sortedBy { it.name }

private fun migrateWith(database: TestDatabase) =
    migrate(MigrationSettings(database.url, database.username, database.password))

private val environment =
    mapOf(
        "PGHOST" to "db.example.test",
        "PGPORT" to "5432",
        "PGDATABASE" to "bff",
        "PGUSER" to "app",
        "PGPASSWORD" to "test-only-password-value",
        "PGSSLMODE" to "require",
    )

class MigrationTest :
    DescribeSpec({
        describe("the migrate command on PostgreSQL") {
            it("creates both session tables on an empty database") {
                val database = PostgresForTests.emptyDatabase()
                migrateWith(database)
                tableCount(database, "spring_session", "spring_session_attributes") shouldBe 2
            }

            it(
                "creates the events table with seq, kind, payload and created_at on an empty database"
            ) {
                val database = PostgresForTests.emptyDatabase()
                migrateWith(database)
                val columns =
                    rows(
                        database,
                        "SELECT column_name, data_type, is_identity FROM information_schema.columns " +
                            "WHERE table_name = 'events' ORDER BY ordinal_position",
                    )
                columns shouldBe
                    listOf(
                        listOf("seq", "bigint", "YES"),
                        listOf("kind", "text", "NO"),
                        listOf("payload", "jsonb", "NO"),
                        listOf("created_at", "timestamp with time zone", "NO"),
                    )
                val primaryKey =
                    rows(
                        database,
                        "SELECT kcu.column_name FROM information_schema.table_constraints tc " +
                            "JOIN information_schema.key_column_usage kcu " +
                            "ON kcu.constraint_name = tc.constraint_name " +
                            "AND kcu.table_schema = tc.table_schema " +
                            "WHERE tc.table_name = 'events' AND tc.constraint_type = 'PRIMARY KEY'",
                    )
                primaryKey shouldBe listOf(listOf("seq"))
            }

            it("neither fails nor drops the sessions already stored when it runs again") {
                val database = PostgresForTests.migratedDatabase()
                DriverManager.getConnection(database.url, database.username, database.password)
                    .use { connection ->
                        connection.createStatement().use {
                            it.executeUpdate(
                                "INSERT INTO SPRING_SESSION VALUES ('p1','s1',1,1,1800,2000,'user')"
                            )
                        }
                    }
                migrateWith(database)
                scalar(database, "SELECT COUNT(*) FROM SPRING_SESSION") shouldBe 1
            }

            it("lets eight replicas that migrate at the same moment all succeed") {
                val database = PostgresForTests.emptyDatabase()
                val replicas = 8
                val barrier = CyclicBarrier(replicas)
                val pool = Executors.newFixedThreadPool(replicas)
                try {
                    val runs =
                        (1..replicas).map {
                            pool.submit(
                                Callable {
                                    barrier.await()
                                    migrateWith(database)
                                }
                            )
                        }
                    runs.forEach { it.get() }
                } finally {
                    pool.shutdownNow()
                }
                tableCount(database, "spring_session", "spring_session_attributes") shouldBe 2
            }

            it("gives up with a lock timeout when another transaction holds a table it creates") {
                val database = PostgresForTests.emptyDatabase()
                val pool = Executors.newSingleThreadExecutor()
                try {
                    DriverManager.getConnection(database.url, database.username, database.password)
                        .use { holder ->
                            holder.autoCommit = false
                            holder.createStatement().use {
                                it.executeUpdate("CREATE TABLE SPRING_SESSION (x int)")
                            }
                            val run = pool.submit(Callable { migrateWith(database) })

                            val failure =
                                shouldThrow<ExecutionException> { run.get(30, TimeUnit.SECONDS) }

                            generateSequence(failure.cause) { it.cause }
                                .filterIsInstance<SQLException>()
                                .map { it.sqlState }
                                .toList() shouldContain LOCK_NOT_AVAILABLE
                        }
                } finally {
                    pool.shutdown()
                }
            }

            it("records its history in schema_migrations and not in Flyway's default table") {
                val database = PostgresForTests.migratedDatabase()
                scalar(database, "SELECT COUNT(*) FROM schema_migrations WHERE success") shouldBe 3
                tableCount(database, "flyway_schema_history") shouldBe 0
            }

            it(
                "makes the BFF refuse to start without the session tables, naming the migrate command"
            ) {
                val database = PostgresForTests.emptyDatabase()
                createEventsTable(database)
                val error =
                    shouldThrow<Exception> {
                        startApp(
                            "GOLDEN_PATH_SIGNIN=true",
                            "GOLDEN_PATH_BFF_SHARED_SESSION=true",
                            "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                            "OIDC_CLIENT_ID=golden-path",
                            "OIDC_CLIENT_SECRET=test-only-secret-value",
                            *database.properties().toTypedArray(),
                        )
                    }
                var cause: Throwable? = error
                val messages = mutableListOf<String>()
                while (cause != null) {
                    messages += cause.message.orEmpty()
                    cause = cause.cause
                }
                withClue(messages.toString()) {
                    messages.any {
                        it.contains("session table") && it.contains("migrate command")
                    } shouldBe true
                }
            }
        }

        describe("the migration files") {
            it(
                "define every table, column and index of the pinned Spring Session PostgreSQL schema they copy"
            ) {
                val upstream =
                    ClassPathResource("org/springframework/session/jdbc/schema-postgresql.sql")
                        .inputStream
                        .bufferedReader()
                        .readText()
                val ours =
                    File("../migrations")
                        .listFiles { file -> file.name.endsWith(".sql") }!!
                        .sortedBy { it.name }
                        .joinToString("\n") { it.readText() }
                val names =
                    Regex(
                            """CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s+(\w+)""",
                            RegexOption.IGNORE_CASE,
                        )
                        .findAll(upstream)
                        .map { it.groupValues[1] }
                        .toList()
                withClue(names.toString()) { (names.size >= 5) shouldBe true }
                names.forEach { ours shouldContainWithClue it }
                val columns =
                    Regex(
                            """^\s+(\w+)\s+(?:CHAR|BIGINT|INT|VARCHAR|BYTEA)""",
                            setOf(RegexOption.MULTILINE),
                        )
                        .findAll(upstream)
                        .map { it.groupValues[1] }
                        .toSet()
                columns.forEach { ours shouldContainWithClue it }
            }

            it("creates the second migration's indexes concurrently, opening no transaction") {
                val sql = File("../migrations/V2__create_session_indexes.sql").readText()
                sql shouldNotContain "BEGIN;"
                withClue("the second migration must build its indexes concurrently") {
                    sql.contains("CREATE INDEX CONCURRENTLY IF NOT EXISTS") shouldBe true
                }
            }

            it("hold no SET statement, so kore classes each one as an expand migration") {
                val statements =
                    Regex(
                        """(^|;)\s*SET\b""",
                        setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE),
                    )
                File("../migrations")
                    .listFiles { file -> file.name.endsWith(".sql") }!!
                    .filter { statements.containsMatchIn(it.readText()) }
                    .map { it.name } shouldBe emptyList()
            }

            it(
                "lets every migration file hold only expand statements, with no DROP or RENAME in any letter case"
            ) {
                val allowed =
                    listOf("CREATE TABLE IF NOT EXISTS", "CREATE INDEX CONCURRENTLY IF NOT EXISTS")
                val statements =
                    migrationFiles().flatMap { file ->
                        file
                            .readText()
                            .split(";")
                            .map { it.trim() }
                            .filter { it.isNotEmpty() }
                            .map { file.name to it }
                    }
                withClue("every statement must start with one of $allowed") {
                    statements.filterNot { (_, statement) ->
                        allowed.any { statement.startsWith(it) }
                    } shouldBe emptyList()
                }
                val destructive = Regex("""\b(DROP|RENAME)\b""", RegexOption.IGNORE_CASE)
                migrationFiles()
                    .filter { destructive.containsMatchIn(it.readText()) }
                    .map { it.name } shouldBe emptyList()
            }

            it("names the missing PostgreSQL variable and never prints the password") {
                val error =
                    shouldThrow<IllegalStateException> {
                        MigrationSettings.from { if (it == "PGPASSWORD") null else environment[it] }
                    }
                error.message!! shouldContainWithClue "PGPASSWORD is not set"
                MigrationSettings.from { environment[it] }.toString() shouldNotContain
                    "test-only-password-value"
            }
        }
    })

private infix fun String.shouldContainWithClue(part: String) {
    withClue("$part is missing from the migrations") { this.contains(part) shouldBe true }
}

package dev.kore.bff.events

import com.zaxxer.hikari.HikariDataSource
import dev.kore.bff.PostgresForTests
import dev.kore.bff.TestDatabase
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import java.sql.DriverManager
import java.sql.SQLException
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

private fun <T> withRepository(
    database: TestDatabase,
    block: (EventRepository) -> T,
): T =
    HikariDataSource()
        .apply {
            jdbcUrl = database.url
            username = database.username
            password = database.password
        }
        .use { block(EventRepository(it)) }

private fun execute(
    database: TestDatabase,
    sql: String,
) {
    DriverManager.getConnection(database.url, database.username, database.password).use { connection
        ->
        connection.createStatement().use { it.execute(sql) }
    }
}

private const val REFUSE_DELETE_FUNCTION =
    """CREATE FUNCTION refuse_delete() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'delete refused'; END $$"""

class EventRepositoryTest :
    DescribeSpec({
        describe("append") {
            it("returns the seq of the row it inserted") {
                withRepository(PostgresForTests.migratedDatabase()) { repository ->
                    repository.append("tick", """{"n": 1}""", 10) shouldBe 1L
                    val second = repository.append("tick", """{"n": 2}""", 10)
                    second shouldBe 2L
                    repository.maxSeq() shouldBe second
                }
            }

            it("deletes every row at or below the new seq minus keepNewest, and keeps the newest") {
                withRepository(PostgresForTests.migratedDatabase()) { repository ->
                    repeat(3) { repository.append("tick", """{"n": $it}""", 2) }
                    repository.readAfter(0).map { it.seq } shouldContainExactly listOf(2L, 3L)
                }
            }

            it("deletes no row above the new seq minus keepNewest") {
                withRepository(PostgresForTests.migratedDatabase()) { repository ->
                    repeat(2) { repository.append("tick", """{"n": $it}""", 5) }
                    repository.readAfter(0).map { it.seq } shouldContainExactly listOf(1L, 2L)
                }
            }

            it(
                "leaves no new row when the delete fails, because insert and delete share one transaction"
            ) {
                val database = PostgresForTests.migratedDatabase()
                withRepository(database) { repository ->
                    repeat(2) { repository.append("tick", """{"n": $it}""", 2) }
                    execute(database, REFUSE_DELETE_FUNCTION)
                    execute(
                        database,
                        "CREATE TRIGGER refuse_delete BEFORE DELETE ON events " +
                            "FOR EACH ROW EXECUTE FUNCTION refuse_delete()",
                    )
                    shouldThrow<SQLException> { repository.append("tick", """{"n": 3}""", 2) }
                    repository.readAfter(0).map { it.seq } shouldContainExactly listOf(1L, 2L)
                }
            }

            it(
                "waits while another connection holds the append lock, and finishes after it is released"
            ) {
                val database = PostgresForTests.migratedDatabase()
                withRepository(database) { repository ->
                    val pool = Executors.newSingleThreadExecutor()
                    try {
                        DriverManager.getConnection(
                                database.url,
                                database.username,
                                database.password,
                            )
                            .use { holder ->
                                holder.createStatement().use {
                                    it.execute("SELECT pg_advisory_lock($EVENTS_APPEND_LOCK)")
                                }
                                val run =
                                    pool.submit(Callable { repository.append("tick", "{}", 10) })
                                shouldThrow<TimeoutException> {
                                    run.get(300, TimeUnit.MILLISECONDS)
                                }
                                holder.createStatement().use {
                                    it.execute("SELECT pg_advisory_unlock($EVENTS_APPEND_LOCK)")
                                }
                                run.get(30, TimeUnit.SECONDS) shouldBe 1L
                            }
                    } finally {
                        pool.shutdownNow()
                    }
                }
            }
        }

        describe("readAfter") {
            it(
                "returns the events above the given seq, in seq order, with their kind and payload"
            ) {
                withRepository(PostgresForTests.migratedDatabase()) { repository ->
                    repeat(3) { repository.append("tick", """{"n": $it}""", 10) }
                    val events = repository.readAfter(1)
                    events.map { it.seq } shouldContainExactly listOf(2L, 3L)
                    events.map { it.kind } shouldContainExactly listOf("tick", "tick")
                    events.map { it.payload } shouldContainExactly
                        listOf("""{"n": 1}""", """{"n": 2}""")
                }
            }

            it("returns no events when no row is above the given seq") {
                withRepository(PostgresForTests.migratedDatabase()) { repository ->
                    repository.append("tick", "{}", 10)
                    repository.readAfter(repository.maxSeq()).shouldBeEmpty()
                }
            }
        }

        describe("oldestSeq") {
            it("returns null for an empty table") {
                withRepository(PostgresForTests.migratedDatabase()) { repository ->
                    repository.oldestSeq() shouldBe null
                }
            }

            it("returns the lowest seq still stored after the delete") {
                withRepository(PostgresForTests.migratedDatabase()) { repository ->
                    repeat(3) { repository.append("tick", "{}", 2) }
                    repository.oldestSeq() shouldBe 2L
                }
            }
        }

        describe("maxSeq") {
            it("returns 0 for an empty table") {
                withRepository(PostgresForTests.migratedDatabase()) { repository ->
                    repository.maxSeq() shouldBe 0L
                }
            }

            it("returns the highest seq stored") {
                withRepository(PostgresForTests.migratedDatabase()) { repository ->
                    repeat(3) { repository.append("tick", "{}", 2) }
                    repository.maxSeq() shouldBe 3L
                }
            }
        }
    })

package dev.kore.bff.events

import dev.kore.bff.PostgresForTests
import dev.kore.bff.TestDatabase
import dev.kore.bff.startApp
import dev.kore.bff.withPool
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldHaveSize
import io.kotest.matchers.shouldBe
import io.kotest.matchers.types.shouldBeInstanceOf
import java.sql.DriverManager
import java.sql.ResultSet
import java.sql.SQLException
import java.time.Duration
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.jdbi.v3.core.Jdbi
import org.jdbi.v3.core.statement.UnableToExecuteStatementException

private const val WAIT_SECONDS: Long = 10L
private const val POLL_MILLIS: Long = 50L
private const val QUIET_MILLIS: Long = 500L
private val RETRY_WAIT: Duration = Duration.ofMillis(50)

private const val REFUSE_DELETE_FUNCTION =
    """CREATE FUNCTION refuse_delete() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'delete refused'; END $$"""

private class RecordingHandler : EventHandler {
    val calls = LinkedBlockingQueue<String>()

    override fun onEvent(seq: Long) {
        calls.put("event $seq")
    }

    override fun onReconnect() {
        calls.put("reconnect")
    }

    fun next(): String =
        calls.poll(WAIT_SECONDS, TimeUnit.SECONDS)
            ?: error("the handler got no call within $WAIT_SECONDS seconds")
}

private class ThrowingHandler : EventHandler {
    override fun onEvent(seq: Long) {
        error("the handler failed on event $seq")
    }

    override fun onReconnect() {
        error("the handler failed on reconnect")
    }
}

private fun listenerFor(
    database: TestDatabase,
    handler: EventHandler,
): EventListener =
    EventListener(database.url, database.username, database.password, RETRY_WAIT).apply {
        register(handler)
        start()
    }

private fun <T> withEvents(
    database: TestDatabase,
    block: (EventRepository) -> T,
): T = withPool(database) { pool -> block(EventRepository(Jdbi.create(pool))) }

private fun execute(
    database: TestDatabase,
    sql: String,
) {
    DriverManager.getConnection(database.url, database.username, database.password).use { connection
        ->
        connection.createStatement().use { it.execute(sql) }
    }
}

private fun listenerConnections(database: TestDatabase): List<Int> =
    DriverManager.getConnection(database.url, database.username, database.password).use { connection
        ->
        connection.createStatement().use { statement ->
            statement
                .executeQuery(
                    "SELECT pid FROM pg_stat_activity WHERE datname = current_database() " +
                        "AND application_name = '$EVENT_LISTENER_APPLICATION_NAME'"
                )
                .use { rows: ResultSet -> buildList { while (rows.next()) add(rows.getInt(1)) } }
        }
    }

private fun awaitNoListener(database: TestDatabase) {
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(WAIT_SECONDS)
    while (listenerConnections(database).isNotEmpty()) {
        check(System.nanoTime() < deadline) {
            "the listening connection did not close within $WAIT_SECONDS seconds"
        }
        Thread.sleep(POLL_MILLIS)
    }
}

class EventListenerTest :
    DescribeSpec({
        describe("the event listener") {
            it("calls the handler once for each append, with the seq as a number") {
                val database = PostgresForTests.migratedDatabase()
                val handler = RecordingHandler()
                listenerFor(database, handler).use {
                    awaitListening(database)
                    withEvents(database) { events ->
                        events.append("tick", "{}", 10)
                        events.append("tick", "{}", 10)
                    }
                    handler.next() shouldBe "event 1"
                    handler.next() shouldBe "event 2"
                }
            }

            it("calls no handler for an append that rolls back") {
                val database = PostgresForTests.migratedDatabase()
                val handler = RecordingHandler()
                listenerFor(database, handler).use {
                    awaitListening(database)
                    withEvents(database) { events ->
                        events.append("tick", "{}", 2)
                        events.append("tick", "{}", 2)
                        handler.next() shouldBe "event 1"
                        handler.next() shouldBe "event 2"
                        execute(database, REFUSE_DELETE_FUNCTION)
                        execute(
                            database,
                            "CREATE TRIGGER refuse_delete BEFORE DELETE ON events " +
                                "FOR EACH ROW EXECUTE FUNCTION refuse_delete()",
                        )
                        val failure =
                            shouldThrow<UnableToExecuteStatementException> {
                                events.append("tick", "{}", 2)
                            }
                        failure.cause.shouldBeInstanceOf<SQLException>()
                        execute(database, "DROP TRIGGER refuse_delete ON events")
                        events.append("tick", "{}", 2)
                    }
                    handler.next() shouldBe "event 4"
                }
            }

            it(
                "calls onReconnect once after its connection is ended, and an append after that arrives"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val handler = RecordingHandler()
                listenerFor(database, handler).use {
                    awaitListening(database)
                    val pid = listenerConnections(database).single()
                    execute(database, "SELECT pg_terminate_backend($pid)")
                    handler.next() shouldBe "reconnect"
                    withEvents(database) { events -> events.append("tick", "{}", 10) }
                    handler.next() shouldBe "event 1"
                }
            }

            it(
                "keeps delivering each append to the other handlers and to the listener, when a handler throws"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val recording = RecordingHandler()
                EventListener(database.url, database.username, database.password, RETRY_WAIT)
                    .apply {
                        register(ThrowingHandler())
                        register(recording)
                        start()
                    }
                    .use {
                        awaitListening(database)
                        withEvents(database) { events ->
                            events.append("tick", "{}", 10)
                            events.append("tick", "{}", 10)
                        }
                        recording.next() shouldBe "event 1"
                        recording.next() shouldBe "event 2"
                        listenerConnections(database).shouldHaveSize(1)
                    }
            }

            it(
                "keeps exactly one listening connection outside the pool, and closes it when the app stops"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray())
                awaitListening(database)
                listenerConnections(database).shouldHaveSize(1)
                context.close()
                awaitNoListener(database)
            }

            it("closes its listening connection when it is closed, and sends nothing after that") {
                val database = PostgresForTests.migratedDatabase()
                val handler = RecordingHandler()
                val listener = listenerFor(database, handler)
                awaitListening(database)
                listener.close()
                awaitNoListener(database)
                withEvents(database) { events -> events.append("tick", "{}", 10) }
                handler.calls.poll(QUIET_MILLIS, TimeUnit.MILLISECONDS) shouldBe null
            }
        }
    })

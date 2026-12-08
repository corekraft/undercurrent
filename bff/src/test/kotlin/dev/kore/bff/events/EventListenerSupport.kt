package dev.kore.bff.events

import dev.kore.bff.TestDatabase
import java.sql.DriverManager
import java.util.concurrent.TimeUnit

private const val LISTEN_WAIT_SECONDS: Long = 10L
private const val LISTEN_POLL_MILLIS: Long = 50L
private const val LISTEN_QUERY: String = "LISTEN events"

internal fun awaitListening(database: TestDatabase) {
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(LISTEN_WAIT_SECONDS)
    while (!isListening(database)) {
        check(System.nanoTime() < deadline) {
            "the listener did not run \"$LISTEN_QUERY\" within $LISTEN_WAIT_SECONDS seconds"
        }
        Thread.sleep(LISTEN_POLL_MILLIS)
    }
}

private fun isListening(database: TestDatabase): Boolean =
    DriverManager.getConnection(database.url, database.username, database.password).use { connection
        ->
        connection.createStatement().use { statement ->
            statement
                .executeQuery(
                    "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() " +
                        "AND application_name = '$EVENT_LISTENER_APPLICATION_NAME' " +
                        "AND state = 'idle' AND query = '$LISTEN_QUERY'"
                )
                .use { rows -> rows.next() }
        }
    }

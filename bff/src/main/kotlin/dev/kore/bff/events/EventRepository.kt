package dev.kore.bff.events

import java.sql.Connection
import java.sql.ResultSet
import java.time.Instant
import java.time.OffsetDateTime
import javax.sql.DataSource

internal const val EVENTS_APPEND_LOCK: Long = 3532L

data class Event(
    val seq: Long,
    val kind: String,
    val payload: String,
    val createdAt: Instant,
)

class EventRepository(private val dataSource: DataSource) {
    fun append(
        kind: String,
        payload: String,
        keepNewest: Long,
    ): Long =
        dataSource.connection.use { connection ->
            connection.autoCommit = false
            var committed = false
            try {
                lockAppends(connection)
                val seq = insert(connection, kind, payload)
                announce(connection, seq)
                deleteOlderThan(connection, seq - keepNewest)
                connection.commit()
                committed = true
                seq
            } finally {
                if (!committed) connection.rollback()
            }
        }

    fun readAfter(seq: Long): List<Event> =
        dataSource.connection.use { connection ->
            connection
                .prepareStatement(
                    "SELECT seq, kind, payload::text AS payload, created_at " +
                        "FROM events WHERE seq > ? ORDER BY seq"
                )
                .use { query ->
                    query.setLong(1, seq)
                    query.executeQuery().use { rows ->
                        buildList { while (rows.next()) add(rows.toEvent()) }
                    }
                }
        }

    fun oldestSeq(): Long? =
        dataSource.connection.use { connection ->
            connection.createStatement().use { statement ->
                statement.executeQuery("SELECT MIN(seq) FROM events").use { rows ->
                    rows.next()
                    val value = rows.getLong(1)
                    if (rows.wasNull()) null else value
                }
            }
        }

    fun maxSeq(): Long =
        dataSource.connection.use { connection ->
            connection.createStatement().use { statement ->
                statement.executeQuery("SELECT COALESCE(MAX(seq), 0) FROM events").use { rows ->
                    rows.next()
                    rows.getLong(1)
                }
            }
        }

    private fun lockAppends(connection: Connection) {
        connection.prepareStatement("SELECT pg_advisory_xact_lock(?)").use { lock ->
            lock.setLong(1, EVENTS_APPEND_LOCK)
            lock.execute()
        }
    }

    private fun insert(
        connection: Connection,
        kind: String,
        payload: String,
    ): Long =
        connection
            .prepareStatement(
                "INSERT INTO events (kind, payload) VALUES (?, ?::jsonb) RETURNING seq"
            )
            .use { insert ->
                insert.setString(1, kind)
                insert.setString(2, payload)
                insert.executeQuery().use { rows ->
                    rows.next()
                    rows.getLong(1)
                }
            }

    private fun announce(
        connection: Connection,
        seq: Long,
    ) {
        connection.prepareStatement("SELECT pg_notify('events', ?)").use { notify ->
            notify.setString(1, seq.toString())
            notify.execute()
        }
    }

    private fun deleteOlderThan(
        connection: Connection,
        seq: Long,
    ) {
        connection.prepareStatement("DELETE FROM events WHERE seq <= ?").use { delete ->
            delete.setLong(1, seq)
            delete.executeUpdate()
        }
    }

    private fun ResultSet.toEvent(): Event =
        Event(
            seq = getLong("seq"),
            kind = getString("kind"),
            payload = getString("payload"),
            createdAt = getObject("created_at", OffsetDateTime::class.java).toInstant(),
        )
}

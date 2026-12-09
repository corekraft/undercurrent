package dev.kore.bff.events

import dev.kore.bff.tiles.BOARD_SIZE
import dev.kore.bff.tiles.TILE_KIND
import java.sql.ResultSet
import java.time.Instant
import java.time.OffsetDateTime
import org.jdbi.v3.core.Jdbi
import org.jdbi.v3.core.JdbiException

internal const val EVENTS_APPEND_LOCK: Long = 3532L

private const val TRIM_EVENTS =
    """
    DELETE FROM events
    WHERE seq <= :trimUpTo
      AND seq NOT IN (
        SELECT MAX(seq)
        FROM events
        WHERE kind = :tileKind
          AND payload -> 'x' BETWEEN to_jsonb(0) AND to_jsonb(:lastCell)
          AND payload -> 'y' BETWEEN to_jsonb(0) AND to_jsonb(:lastCell)
        GROUP BY payload -> 'x', payload -> 'y'
      )
    """

data class Event(
    val seq: Long,
    val kind: String,
    val payload: String,
    val createdAt: Instant,
)

class EventRepository(private val jdbi: Jdbi) {
    fun append(
        kind: String,
        payload: String,
        keepNewest: Long,
    ): Long =
        jdbi.inTransaction<Long, RuntimeException> { handle ->
            handle.select("SELECT pg_advisory_xact_lock(?)", EVENTS_APPEND_LOCK).mapToMap().list()
            val seq =
                handle
                    .createQuery(
                        "INSERT INTO events (kind, payload) VALUES (?, ?::jsonb) RETURNING seq"
                    )
                    .bind(0, kind)
                    .bind(1, payload)
                    .mapTo(Long::class.javaObjectType)
                    .one()
            handle.select("SELECT pg_notify('events', ?)", seq.toString()).mapToMap().list()
            handle
                .createUpdate(TRIM_EVENTS)
                .bind("trimUpTo", seq - keepNewest)
                .bind("tileKind", TILE_KIND)
                .bind("lastCell", BOARD_SIZE - 1)
                .execute()
            seq
        }

    fun readAfter(seq: Long): List<Event> =
        jdbi.withHandle<List<Event>, RuntimeException> { handle ->
            handle
                .createQuery(
                    "SELECT seq, kind, payload::text AS payload, created_at " +
                        "FROM events WHERE seq > ? ORDER BY seq"
                )
                .bind(0, seq)
                .map { rows, _ -> rows.toEvent() }
                .list()
        }

    fun firstSeqOfNewestRun(): Long? =
        jdbi.withHandle<Long?, RuntimeException> { handle ->
            handle
                .createQuery(
                    "SELECT MAX(e.seq) FROM events e " +
                        "WHERE NOT EXISTS (SELECT 1 FROM events p WHERE p.seq = e.seq - 1)"
                )
                .mapTo(Long::class.javaObjectType)
                .findOne()
                .orElse(null)
        }

    fun maxSeq(): Long =
        jdbi.withHandle<Long, RuntimeException> { handle ->
            handle
                .createQuery("SELECT COALESCE(MAX(seq), 0) FROM events")
                .mapTo(Long::class.javaObjectType)
                .one()
        }

    fun checkEventsTable() {
        jdbi.useHandle<RuntimeException> { handle ->
            try {
                handle.createQuery("SELECT * FROM events WHERE 1=0").mapToMap().list()
            } catch (failure: JdbiException) {
                val cause = failure.cause ?: failure
                throw IllegalStateException(
                    "the events table is missing or unreadable in the event database: " +
                        "${cause.message}; run the migrate command against it before the app starts",
                    cause,
                )
            }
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

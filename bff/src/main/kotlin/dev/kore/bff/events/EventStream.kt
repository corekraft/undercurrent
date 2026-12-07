package dev.kore.bff.events

import java.time.Duration

fun interface StreamClock {
    fun sleep(duration: Duration)
}

object SystemStreamClock : StreamClock {
    override fun sleep(duration: Duration) {
        Thread.sleep(duration.toMillis())
    }
}

class EventStream(
    private val repository: EventRepository,
    private val pollInterval: Duration,
    private val clock: StreamClock,
) {
    fun serve(
        lastEventId: Long?,
        isOpen: () -> Boolean = { true },
        send: (String) -> Unit,
    ) {
        if (!isOpen()) return
        var cursor = resumeCursor(lastEventId, send)
        while (isOpen()) {
            val events = repository.readAfter(cursor)
            if (events.isEmpty()) {
                send(HEARTBEAT_FRAME)
            }
            for (event in events) {
                send(frameOf(event))
                cursor = event.seq
            }
            clock.sleep(pollInterval)
        }
    }

    private fun resumeCursor(
        lastEventId: Long?,
        send: (String) -> Unit,
    ): Long {
        if (lastEventId != null && isBehindKept(lastEventId)) {
            val newest = repository.maxSeq()
            send(resetFrameOf(newest))
            return newest
        }
        return lastEventId ?: repository.maxSeq()
    }

    private fun isBehindKept(lastEventId: Long): Boolean {
        val oldest = repository.oldestSeq() ?: return false
        return lastEventId < oldest - 1
    }
}

internal val HEARTBEAT_FRAME: String = listOf(": heartbeat", "", "").joinToString("\n")

internal fun resetFrameOf(seq: Long): String =
    listOf("event: reset", """data: {"seq": $seq}""", "", "").joinToString("\n")

internal fun frameOf(event: Event): String =
    listOf("id: ${event.seq}", "event: ${event.kind}", "data: ${event.payload}", "", "")
        .joinToString("\n")

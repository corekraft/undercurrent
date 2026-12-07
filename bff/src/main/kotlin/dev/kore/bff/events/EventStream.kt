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
        var cursor = lastEventId ?: repository.maxSeq()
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
}

internal val HEARTBEAT_FRAME: String = listOf(": heartbeat", "", "").joinToString("\n")

internal fun frameOf(event: Event): String =
    listOf("id: ${event.seq}", "event: ${event.kind}", "data: ${event.payload}", "", "")
        .joinToString("\n")

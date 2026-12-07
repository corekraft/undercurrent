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
            for (event in repository.readAfter(cursor)) {
                send(frameOf(event))
                cursor = event.seq
            }
            clock.sleep(pollInterval)
        }
    }
}

internal fun frameOf(event: Event): String =
    listOf("id: ${event.seq}", "event: ${event.kind}", "data: ${event.payload}", "", "")
        .joinToString("\n")

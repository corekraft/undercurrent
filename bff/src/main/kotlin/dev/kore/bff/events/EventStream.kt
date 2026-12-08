package dev.kore.bff.events

import java.time.Duration

class EventStream(
    private val subscription: Subscription,
    private val heartbeatInterval: Duration,
) {
    fun serve(send: (String) -> Unit) {
        try {
            while (!subscription.closed) {
                val frame = subscription.next(heartbeatInterval)
                if (subscription.closed) break
                send(frame ?: HEARTBEAT_FRAME)
            }
        } finally {
            subscription.close()
        }
    }

    fun stop() {
        subscription.close()
    }
}

internal val HEARTBEAT_FRAME: String = listOf(": heartbeat", "", "").joinToString("\n")

internal fun resetFrameOf(seq: Long): String =
    listOf("event: reset", """data: {"seq": $seq}""", "", "").joinToString("\n")

internal fun frameOf(event: Event): String =
    listOf("id: ${event.seq}", "event: ${event.kind}", "data: ${event.payload}", "", "")
        .joinToString("\n")

package dev.kore.bff.events

import dev.kore.bff.platform.PlatformFacts
import java.time.Duration

class EventStream(
    private val subscription: Subscription,
    private val heartbeatInterval: Duration,
    private val platformFrame: String,
) {
    fun serve(send: (String) -> Unit) {
        try {
            send(platformFrame)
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

internal fun platformFrameOf(
    platform: PlatformFacts,
    seq: Long,
): String =
    listOf(
            "event: platform",
            """data: {"pod": ${jsonString(platform.pod)}, "digest": ${jsonString(platform.digest)}, "seq": $seq}""",
            "",
            "",
        )
        .joinToString("\n")

private fun jsonString(value: String): String = buildString {
    append('"')
    value.forEach { char ->
        when {
            char == '"' -> append("\\\"")
            char == '\\' -> append("\\\\")
            char < ' ' -> append("\\u%04x".format(char.code))
            else -> append(char)
        }
    }
    append('"')
}

internal fun resetFrameOf(seq: Long): String =
    listOf("event: reset", """data: {"seq": $seq}""", "", "").joinToString("\n")

internal fun frameOf(event: Event): String =
    listOf("id: ${event.seq}", "event: ${event.kind}", "data: ${event.payload}", "", "")
        .joinToString("\n")

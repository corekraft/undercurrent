package dev.kore.bff.events

import dev.kore.bff.platform.PlatformFacts
import java.time.Duration
import java.util.concurrent.atomic.AtomicBoolean

class EventStream(
    private val subscription: Subscription,
    private val heartbeatInterval: Duration,
    private val platformFrame: String,
    private val completeResponse: () -> Unit = {},
) : DrainableStream {
    private val responseEnding = AtomicBoolean(false)
    private val responseEnded = AtomicBoolean(false)

    override val open: Boolean
        get() = !responseEnded.get()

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
            endResponse()
        }
    }

    fun stop() {
        subscription.close()
    }

    override fun closeCleanly() {
        subscription.close()
    }

    override fun forceClose() {
        subscription.close()
        endResponse()
    }

    private fun endResponse() {
        if (responseEnding.compareAndSet(false, true)) {
            completeResponse()
            responseEnded.set(true)
        }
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

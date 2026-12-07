package dev.kore.bff.events

import java.time.Duration

class HeartbeatSettings(val interval: Duration) {
    companion object {
        const val INTERVAL_PROPERTY = "events.heartbeat-interval-ms"
        const val DEFAULT_INTERVAL_MS = 15000L

        fun from(lookup: (String) -> String?): HeartbeatSettings =
            HeartbeatSettings(
                Duration.ofMillis(
                    wholeNumber(
                        lookup,
                        INTERVAL_PROPERTY,
                        DEFAULT_INTERVAL_MS,
                        "it sets how many milliseconds the event stream waits before a heartbeat",
                    )
                )
            )
    }
}

package dev.kore.bff.events

import java.time.Duration

class EventSettings(
    val retention: Long,
    val pollInterval: Duration = Duration.ofMillis(EventSettings.DEFAULT_POLL_INTERVAL_MS),
) {
    companion object {
        const val RETENTION_PROPERTY = "events.retention"
        const val DEFAULT_RETENTION = 10000L
        const val POLL_INTERVAL_PROPERTY = "events.poll-interval-ms"
        const val DEFAULT_POLL_INTERVAL_MS = 1000L

        fun from(lookup: (String) -> String?): EventSettings =
            EventSettings(
                retention =
                    wholeNumber(
                        lookup,
                        RETENTION_PROPERTY,
                        DEFAULT_RETENTION,
                        "it sets how many events the app keeps",
                    ),
                pollInterval =
                    Duration.ofMillis(
                        wholeNumber(
                            lookup,
                            POLL_INTERVAL_PROPERTY,
                            DEFAULT_POLL_INTERVAL_MS,
                            "it sets how many milliseconds the event stream waits between reads",
                        )
                    ),
            )

        private fun wholeNumber(
            lookup: (String) -> String?,
            property: String,
            default: Long,
            meaning: String,
        ): Long {
            val raw = lookup(property)?.takeIf { it.isNotBlank() } ?: return default
            val value = raw.trim().toLongOrNull()
            if (value == null || value < 1) {
                error("$property must be a whole number of at least 1, not \"$raw\"; $meaning")
            }
            return value
        }
    }
}

package dev.kore.bff.events

class EventSettings(val retention: Long) {
    companion object {
        const val RETENTION_PROPERTY = "events.retention"
        const val DEFAULT_RETENTION = 10000L

        fun from(lookup: (String) -> String?): EventSettings {
            val raw =
                lookup(RETENTION_PROPERTY)?.takeIf { it.isNotBlank() }
                    ?: return EventSettings(DEFAULT_RETENTION)
            val value = raw.trim().toLongOrNull()
            if (value == null || value < 1) {
                error(
                    "$RETENTION_PROPERTY must be a whole number of at least 1, not \"$raw\"; " +
                        "it sets how many events the app keeps"
                )
            }
            return EventSettings(value)
        }
    }
}

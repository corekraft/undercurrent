package dev.kore.bff.events

class EventSettings(val retention: Long) {
    companion object {
        const val RETENTION_PROPERTY = "events.retention"
        const val DEFAULT_RETENTION = 10000L

        fun from(lookup: (String) -> String?): EventSettings =
            EventSettings(
                retention =
                    wholeNumber(
                        lookup,
                        RETENTION_PROPERTY,
                        DEFAULT_RETENTION,
                        "it sets how many events the app keeps",
                    )
            )
    }
}

internal fun wholeNumber(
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

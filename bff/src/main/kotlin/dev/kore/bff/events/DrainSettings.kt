package dev.kore.bff.events

import java.time.Duration

class DrainSettings(
    val closeDelay: Duration,
    val maxWait: Duration,
) {
    companion object {
        const val CLOSE_DELAY_PROPERTY = "drain.close-delay-seconds"
        const val MAX_WAIT_PROPERTY = "drain.max-wait-seconds"
        const val DEFAULT_CLOSE_DELAY_SECONDS = 0L
        const val DEFAULT_MAX_WAIT_SECONDS = 30L

        fun from(lookup: (String) -> String?): DrainSettings =
            DrainSettings(
                closeDelay =
                    Duration.ofSeconds(
                        wholeNumber(
                            lookup,
                            CLOSE_DELAY_PROPERTY,
                            DEFAULT_CLOSE_DELAY_SECONDS,
                            "it sets how many seconds the shutdown waits before it closes the event streams",
                            minimum = 0L,
                        )
                    ),
                maxWait =
                    Duration.ofSeconds(
                        wholeNumber(
                            lookup,
                            MAX_WAIT_PROPERTY,
                            DEFAULT_MAX_WAIT_SECONDS,
                            "it sets the most seconds the shutdown waits for event streams to end",
                            minimum = 0L,
                        )
                    ),
            )
    }
}

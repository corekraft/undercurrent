package dev.kore.bff.events

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import java.time.Duration

private fun heartbeatInterval(value: String): (String) -> String? = {
    if (it == "events.heartbeat-interval-ms") value else null
}

class HeartbeatSettingsTest :
    DescribeSpec({
        describe("the events.heartbeat-interval-ms setting") {
            it("writes a heartbeat every 15 seconds when the setting is not set") {
                HeartbeatSettings.from { null }.interval shouldBe Duration.ofSeconds(15)
            }

            it("writes a heartbeat every N milliseconds the setting names, when it is at least 1") {
                HeartbeatSettings.from(heartbeatInterval("250")).interval shouldBe
                    Duration.ofMillis(250)
            }

            it("refuses a value of 0 with an error that names events.heartbeat-interval-ms") {
                val error =
                    shouldThrow<IllegalStateException> {
                        HeartbeatSettings.from(heartbeatInterval("0"))
                    }
                error.message.orEmpty() shouldContain "events.heartbeat-interval-ms"
            }

            it("refuses a negative value with an error that names events.heartbeat-interval-ms") {
                val error =
                    shouldThrow<IllegalStateException> {
                        HeartbeatSettings.from(heartbeatInterval("-5"))
                    }
                error.message.orEmpty() shouldContain "events.heartbeat-interval-ms"
            }

            it(
                "refuses a value that is not a whole number with an error that names events.heartbeat-interval-ms"
            ) {
                val error =
                    shouldThrow<IllegalStateException> {
                        HeartbeatSettings.from(heartbeatInterval("soon"))
                    }
                error.message.orEmpty() shouldContain "events.heartbeat-interval-ms"
            }
        }
    })

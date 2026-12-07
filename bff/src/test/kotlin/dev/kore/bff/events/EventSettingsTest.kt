package dev.kore.bff.events

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import java.time.Duration

private fun retention(value: String): (String) -> String? = {
    if (it == "events.retention") value else null
}

private fun pollInterval(value: String): (String) -> String? = {
    if (it == "events.poll-interval-ms") value else null
}

class EventSettingsTest :
    DescribeSpec({
        describe("the events.poll-interval-ms setting") {
            it("waits one second between reads when the setting is not set") {
                EventSettings.from { null }.pollInterval shouldBe Duration.ofSeconds(1)
            }

            it(
                "waits the number of milliseconds the setting names when it is a whole number of at least 1"
            ) {
                EventSettings.from(pollInterval("250")).pollInterval shouldBe Duration.ofMillis(250)
            }

            it("refuses a value of 0 with an error that names events.poll-interval-ms") {
                val error =
                    shouldThrow<IllegalStateException> {
                        EventSettings.from(pollInterval("0"))
                    }
                error.message.orEmpty() shouldContain "events.poll-interval-ms"
            }

            it(
                "refuses a value that is not a whole number with an error that names events.poll-interval-ms"
            ) {
                val error =
                    shouldThrow<IllegalStateException> {
                        EventSettings.from(pollInterval("fast"))
                    }
                error.message.orEmpty() shouldContain "events.poll-interval-ms"
            }
        }

        describe("the events.retention setting") {
            it("keeps 10000 events when the setting is not set") {
                EventSettings.from { null }.retention shouldBe 10000L
            }

            it(
                "keeps the number of events the setting names when it is a whole number of at least 1"
            ) {
                EventSettings.from(retention("250")).retention shouldBe 250L
            }

            it("refuses a value of 0 with an error that names events.retention") {
                val error =
                    shouldThrow<IllegalStateException> { EventSettings.from(retention("0")) }
                error.message.orEmpty() shouldContain "events.retention"
            }

            it("refuses a negative value with an error that names events.retention") {
                val error =
                    shouldThrow<IllegalStateException> { EventSettings.from(retention("-5")) }
                error.message.orEmpty() shouldContain "events.retention"
            }

            it(
                "refuses a value that is not a whole number with an error that names events.retention"
            ) {
                val error =
                    shouldThrow<IllegalStateException> { EventSettings.from(retention("1.5")) }
                error.message.orEmpty() shouldContain "events.retention"
            }
        }
    })

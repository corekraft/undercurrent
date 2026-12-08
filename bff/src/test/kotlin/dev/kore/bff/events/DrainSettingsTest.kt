package dev.kore.bff.events

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import java.time.Duration

private fun drainProperties(values: Map<String, String>): (String) -> String? = { values[it] }

class DrainSettingsTest :
    DescribeSpec({
        describe("the drain settings") {
            it("closes streams at once and waits at most 30 seconds when neither setting is set") {
                val settings = DrainSettings.from { null }

                settings.closeDelay shouldBe Duration.ZERO
                settings.maxWait shouldBe Duration.ofSeconds(30)
            }

            it("reads drain.close-delay-seconds and drain.max-wait-seconds as whole seconds") {
                val settings =
                    DrainSettings.from(
                        drainProperties(
                            mapOf(
                                "drain.close-delay-seconds" to "4",
                                "drain.max-wait-seconds" to "20",
                            )
                        )
                    )

                settings.closeDelay shouldBe Duration.ofSeconds(4)
                settings.maxWait shouldBe Duration.ofSeconds(20)
            }

            it("accepts 0 for drain.close-delay-seconds, so that streams close at once") {
                DrainSettings.from(drainProperties(mapOf("drain.close-delay-seconds" to "0")))
                    .closeDelay shouldBe Duration.ZERO
            }

            it("refuses a negative drain.close-delay-seconds with an error that names it") {
                val error =
                    shouldThrow<IllegalStateException> {
                        DrainSettings.from(
                            drainProperties(mapOf("drain.close-delay-seconds" to "-1"))
                        )
                    }
                error.message.orEmpty() shouldContain "drain.close-delay-seconds"
            }

            it("refuses a negative drain.max-wait-seconds with an error that names it") {
                val error =
                    shouldThrow<IllegalStateException> {
                        DrainSettings.from(drainProperties(mapOf("drain.max-wait-seconds" to "-1")))
                    }
                error.message.orEmpty() shouldContain "drain.max-wait-seconds"
            }

            it("refuses a drain.max-wait-seconds that is not a whole number, naming it") {
                val error =
                    shouldThrow<IllegalStateException> {
                        DrainSettings.from(
                            drainProperties(mapOf("drain.max-wait-seconds" to "soon"))
                        )
                    }
                error.message.orEmpty() shouldContain "drain.max-wait-seconds"
            }
        }
    })

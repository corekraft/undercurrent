package dev.kore.bff.cockpit

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe

private const val MINUTE_MILLIS = 60_000L

class RateLimitTest :
    DescribeSpec({
        describe("RateLimit.admit") {
            it("admits 60 posts from one credential inside one minute") {
                val limit = RateLimit(clock = { 0L })

                repeat(60) { limit.admit("token-a") shouldBe true }
            }

            it("refuses the 61st post from one credential inside the same minute") {
                val limit = RateLimit(clock = { 0L })
                repeat(60) { limit.admit("token-a") }

                limit.admit("token-a") shouldBe false
            }

            it("counts each credential apart, so one credential's burst does not refuse another") {
                val limit = RateLimit(clock = { 0L })
                repeat(60) { limit.admit("token-a") }

                limit.admit("token-b") shouldBe true
            }

            it("starts a new count at the next minute, so a refused credential is admitted again") {
                var now = 0L
                val limit = RateLimit(clock = { now })
                repeat(60) { limit.admit("token-a") }
                limit.admit("token-a") shouldBe false

                now = MINUTE_MILLIS

                limit.admit("token-a") shouldBe true
            }
        }
    })

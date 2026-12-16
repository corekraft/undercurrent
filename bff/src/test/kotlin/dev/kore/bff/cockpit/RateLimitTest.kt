package dev.kore.bff.cockpit

import dev.kore.bff.PostgresForTests
import dev.kore.bff.withPool
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe

private const val MINUTE_MILLIS = 60_000L

private fun withLimit(
    clock: () -> Long,
    block: (RateLimit) -> Unit,
) {
    withPool(PostgresForTests.migratedDatabase()) { pool -> block(RateLimit(pool, clock)) }
}

class RateLimitTest :
    DescribeSpec({
        describe("RateLimit.admit") {
            it("admits 60 posts from one credential inside one minute") {
                withLimit(clock = { 0L }) { limit ->
                    repeat(60) { limit.admit("token-a") shouldBe RateDecision.Admitted }
                }
            }

            it("refuses the 61st post from one credential inside the same minute with status 429") {
                withLimit(clock = { 0L }) { limit ->
                    repeat(60) { limit.admit("token-a") }

                    limit.admit("token-a") shouldBe RateDecision.Refused
                    RateDecision.Refused.HTTP_STATUS shouldBe 429
                }
            }

            it("counts each credential apart, so one credential's burst does not refuse another") {
                withLimit(clock = { 0L }) { limit ->
                    repeat(60) { limit.admit("token-a") }

                    limit.admit("token-b") shouldBe RateDecision.Admitted
                }
            }

            it("starts a new count at the next minute, so a refused credential is admitted again") {
                var now = 0L
                withLimit(clock = { now }) { limit ->
                    repeat(60) { limit.admit("token-a") }
                    limit.admit("token-a") shouldBe RateDecision.Refused

                    now = MINUTE_MILLIS

                    limit.admit("token-a") shouldBe RateDecision.Admitted
                }
            }

            it(
                "shares one count between two replicas on the same database, so the 61st post is refused by either"
            ) {
                withPool(PostgresForTests.migratedDatabase()) { pool ->
                    val replicaOne = RateLimit(pool, clock = { 0L })
                    val replicaTwo = RateLimit(pool, clock = { 0L })
                    repeat(30) { replicaOne.admit("token-a") }
                    repeat(30) { replicaTwo.admit("token-a") }

                    replicaOne.admit("token-a") shouldBe RateDecision.Refused
                    replicaTwo.admit("token-a") shouldBe RateDecision.Refused
                }
            }
        }
    })

package dev.kore.bff.cockpit

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.comparables.shouldBeLessThan
import io.kotest.matchers.shouldBe
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

internal const val NOW_TEXT = "2026-12-16T12:00:00Z"
internal val NOW: Instant = Instant.parse(NOW_TEXT)
internal val CLOCK: Clock = Clock.fixed(NOW, ZoneOffset.UTC)
internal val FRESH: Instant = NOW.minusSeconds(30)
internal const val NONPROD = "undercurrent--nonprod"
internal const val PROD = "undercurrent--prod"
internal const val BFF = "undercurrent-bff"
internal const val FRONTEND = "undercurrent-frontend"
internal const val AVAILABLE_QUERY =
    """kube_deployment_status_replicas_available{namespace=~"undercurrent--.*",deployment=~"undercurrent-bff|undercurrent-frontend"} and (timestamp(kube_deployment_status_replicas_available{namespace=~"undercurrent--.*",deployment=~"undercurrent-bff|undercurrent-frontend"}) > time() - 180)"""
internal const val SPEC_QUERY =
    """kube_deployment_spec_replicas{namespace=~"undercurrent--.*",deployment=~"undercurrent-bff|undercurrent-frontend"} and (timestamp(kube_deployment_spec_replicas{namespace=~"undercurrent--.*",deployment=~"undercurrent-bff|undercurrent-frontend"}) > time() - 180)"""

internal fun fleetAnswer(
    available: List<Series>,
    specs: List<Series>,
    at: Instant = FRESH,
    delayMillis: Long = 0,
): (String) -> StubAnswer = { promql ->
    when (promql) {
        AVAILABLE_QUERY -> StubAnswer.vector(at, available).copy(delayMillis = delayMillis)
        SPEC_QUERY -> StubAnswer.vector(at, specs).copy(delayMillis = delayMillis)
        else -> StubAnswer.NOT_FOUND
    }
}

internal fun deployments(
    namespace: String,
    bff: String?,
    frontend: String?,
): List<Series> =
    listOfNotNull(
        bff?.let { Series(namespace, BFF, it) },
        frontend?.let { Series(namespace, FRONTEND, it) },
    )

// Each test answers from one stub that plays Prometheus, through the real HTTP client.
private fun StubPrometheus.availability(): CockpitAvailability = CockpitAvailability(url, CLOCK)

class CockpitAvailabilityTest :
    DescribeSpec({
        describe("the availability answer") {
            it("answers up when each part has at least one available replica") {
                StubPrometheus(
                        fleetAnswer(
                            available = deployments(NONPROD, bff = "2", frontend = "1"),
                            specs = deployments(NONPROD, bff = "2", frontend = "1"),
                        )
                    )
                    .use { stub ->
                        val answer = stub.availability().read()

                        answer.state shouldBe "up"
                        answer.parts shouldBe
                            listOf(
                                AvailabilityPart(BFF, 2, 2),
                                AvailabilityPart(FRONTEND, 1, 1),
                            )
                        answer.checkedAt shouldBe NOW_TEXT
                    }
            }

            it("answers down when a part has no available replica") {
                StubPrometheus(
                        fleetAnswer(
                            available = deployments(NONPROD, bff = "0", frontend = "1"),
                            specs = deployments(NONPROD, bff = "2", frontend = "1"),
                        )
                    )
                    .use { stub ->
                        val answer = stub.availability().read()

                        answer.state shouldBe "down"
                        answer.parts.first() shouldBe AvailabilityPart(BFF, 0, 2)
                    }
            }

            it("answers cannot-tell when Prometheus answers with an error") {
                StubPrometheus { StubAnswer.FAILED }
                    .use { stub ->
                        val answer = stub.availability().read()

                        answer.state shouldBe "cannot-tell"
                        answer.parts shouldBe
                            listOf(
                                AvailabilityPart(BFF, null, null),
                                AvailabilityPart(FRONTEND, null, null),
                            )
                    }
            }

            it("answers cannot-tell when Prometheus cannot be reached") {
                val unreachable = StubPrometheus { StubAnswer.FAILED }.also { it.close() }

                unreachable.availability().read().state shouldBe "cannot-tell"
            }

            it("answers cannot-tell when a part has no sample") {
                StubPrometheus(
                        fleetAnswer(
                            available = deployments(NONPROD, bff = "2", frontend = null),
                            specs = deployments(NONPROD, bff = "2", frontend = "1"),
                        )
                    )
                    .use { stub ->
                        val answer = stub.availability().read()

                        answer.state shouldBe "cannot-tell"
                        answer.parts shouldBe
                            listOf(
                                AvailabilityPart(BFF, 2, 2),
                                AvailabilityPart(FRONTEND, null, 1),
                            )
                    }
            }

            it("answers cannot-tell when Prometheus returns an empty result for both metrics") {
                StubPrometheus(fleetAnswer(available = emptyList(), specs = emptyList())).use { stub
                    ->
                    val answer = stub.availability().read()

                    answer.state shouldBe "cannot-tell"
                    answer.parts shouldBe
                        listOf(
                            AvailabilityPart(BFF, null, null),
                            AvailabilityPart(FRONTEND, null, null),
                        )
                }
            }

            it(
                "sends each fixed query with its 3-minute age filter as the exact text, and no other query"
            ) {
                StubPrometheus(
                        fleetAnswer(
                            available = deployments(NONPROD, bff = "2", frontend = "1"),
                            specs = deployments(NONPROD, bff = "2", frontend = "1"),
                        )
                    )
                    .use { stub ->
                        stub.availability().read()

                        stub.requestCount shouldBe 2
                        stub.queries.toSet() shouldBe setOf(AVAILABLE_QUERY, SPEC_QUERY)
                    }
            }

            it("answers cannot-tell when no answer comes within 2 seconds") {
                StubPrometheus(
                        fleetAnswer(
                            available = deployments(NONPROD, bff = "2", frontend = "1"),
                            specs = deployments(NONPROD, bff = "2", frontend = "1"),
                            delayMillis = 4_000,
                        )
                    )
                    .use { stub ->
                        val started = System.nanoTime()
                        val answer = stub.availability().read()
                        val elapsedMillis = (System.nanoTime() - started) / 1_000_000

                        answer.state shouldBe "cannot-tell"
                        elapsedMillis shouldBeLessThan 3_500L
                    }
            }

            it("answers cannot-tell when samples come from more than one namespace") {
                StubPrometheus(
                        fleetAnswer(
                            available =
                                deployments(NONPROD, bff = "2", frontend = null) +
                                    deployments(PROD, bff = null, frontend = "1"),
                            specs =
                                deployments(NONPROD, bff = "2", frontend = null) +
                                    deployments(PROD, bff = null, frontend = "1"),
                        )
                    )
                    .use { stub ->
                        val answer = stub.availability().read()

                        answer.state shouldBe "cannot-tell"
                        answer.parts shouldBe
                            listOf(
                                AvailabilityPart(BFF, null, null),
                                AvailabilityPart(FRONTEND, null, null),
                            )
                    }
            }
        }

        describe("the Prometheus address") {
            it("uses the default address when COCKPIT_PROMETHEUS_URL is not set") {
                PrometheusAddress.from { null } shouldBe "http://prometheus-server.observability:80"
            }

            it("uses COCKPIT_PROMETHEUS_URL in place of the default when it is set") {
                PrometheusAddress.from { "http://127.0.0.1:9090" } shouldBe "http://127.0.0.1:9090"
            }

            it("uses the default address when COCKPIT_PROMETHEUS_URL is blank") {
                PrometheusAddress.from { "  " } shouldBe "http://prometheus-server.observability:80"
            }
        }
    })

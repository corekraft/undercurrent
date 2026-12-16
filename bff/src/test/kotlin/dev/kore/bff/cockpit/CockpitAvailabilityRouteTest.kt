package dev.kore.bff.cockpit

import dev.kore.bff.flags.FlagStates
import dev.kore.bff.get
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.setup.MockMvcBuilders

private const val ROUTE = "/api/cockpit/availability"
private const val FLAG_ON = """{"undercurrent.cockpit-availability":true}"""

private fun mockMvcFor(
    prometheusUrl: String,
    flagState: String?,
): MockMvc =
    MockMvcBuilders.standaloneSetup(
            CockpitAvailabilityController(
                CockpitAvailability(prometheusUrl, CLOCK),
                FlagStates { flagState },
            )
        )
        .build()

private fun healthyFleet(): (String) -> StubAnswer =
    fleetAnswer(
        available = deployments(NONPROD, bff = "2", frontend = "1"),
        specs = deployments(NONPROD, bff = "2", frontend = "1"),
    )

class CockpitAvailabilityRouteTest :
    DescribeSpec({
        describe("GET /api/cockpit/availability") {
            it(
                "sends only the fixed queries, one per metric, and no request value reaches a query"
            ) {
                StubPrometheus(healthyFleet()).use { stub ->
                    val mvc = mockMvcFor(stub.url, FLAG_ON)

                    mvc.perform(
                            get(ROUTE)
                                .param("query", "up")
                                .param("namespace", "undercurrent--other")
                                .param("deployment", "not-ours")
                        )
                        .andReturn()
                        .response
                        .status shouldBe 200

                    stub.requestCount shouldBe 2
                    stub.queries.toSet() shouldBe setOf(AVAILABLE_QUERY, SPEC_QUERY)
                }
            }

            it("answers 404 and sends no query to Prometheus while the flag is off") {
                StubPrometheus(healthyFleet()).use { stub ->
                    val mvc = mockMvcFor(stub.url, flagState = null)

                    mvc.perform(get(ROUTE)).andReturn().response.status shouldBe 404
                    stub.requestCount shouldBe 0
                }
            }
        }
    })

class CockpitAvailabilitySignInTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext
        lateinit var stub: StubPrometheus

        beforeSpec {
            stub = StubPrometheus(healthyFleet())
            context =
                startApp(
                    "GOLDEN_PATH_SIGNIN=true",
                    "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                    "OIDC_CLIENT_ID=golden-path",
                    "OIDC_CLIENT_SECRET=test-only-secret-value",
                    "COCKPIT_PROMETHEUS_URL=${stub.url}",
                )
        }
        afterSpec {
            context.close()
            stub.close()
        }

        describe("GET /api/cockpit/availability with sign-in on") {
            it("refuses a request without sign-in and sends no query to Prometheus") {
                val response = context.get(ROUTE)

                response.statusCode() shouldBe 302
                stub.requestCount shouldBe 0
            }
        }
    })

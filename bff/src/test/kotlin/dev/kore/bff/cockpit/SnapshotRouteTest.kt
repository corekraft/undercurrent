package dev.kore.bff.cockpit

import dev.kore.bff.PostgresForTests
import dev.kore.bff.flags.FlagStates
import dev.kore.bff.get
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.startApp
import dev.kore.bff.withPool
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldNotContain
import java.sql.DriverManager
import java.time.Instant
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.test.web.servlet.MvcResult
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper

private const val ROUTE = "/api/cockpit/snapshot"
private const val FLAG_ON = """{"undercurrent.cockpit-snapshot":true}"""
private const val OBSERVED = "2026-12-16T10:00:00Z"
private const val LATER = "2026-12-16T12:00:00Z"
private const val IDEA = "undercurrent:idea:01JZ8Q3K5M7N9P2R4T6V8W0X2A"
private const val OTHER_IDEA = "delivery-probe:idea:01JZ8Q3K5M7N9P2R4T6V8W0X2D"
private const val PLAN = "undercurrent:plan:01JZ8Q3K5M7N9P2R4T6V8W0X2B"
private const val STEP = "undercurrent:planstep:01JZ8Q3K5M7N9P2R4T6V8W0X2C"
private const val IDEA_BODY =
    """{"title":"Ship the read route","flag":null,"stage":"building","state":"building","blocked":null,"moneyAsk":false}"""
private val MAPPER = ObjectMapper()

private class FakeLatestView(private val records: List<LatestRecord>) : LatestView {
    var reads = 0

    override fun all(): List<LatestRecord> {
        reads += 1
        return records
    }
}

private fun latest(
    id: Long,
    subjectKey: String,
    kind: String,
    body: String,
    at: String = OBSERVED,
) = LatestRecord(id, subjectKey, kind, MAPPER.readTree(body), Instant.parse(at))

private val PLAN_RECORD =
    latest(4, PLAN, "plan", """{"service":"undercurrent","purpose":"ship","source":"kore"}""")

private fun perform(
    view: LatestView?,
    flagState: String? = FLAG_ON,
): MvcResult =
    MockMvcBuilders.standaloneSetup(SnapshotController(view, FlagStates { flagState }))
        .build()
        .perform(get(ROUTE))
        .andReturn()

private fun JsonNode.service(name: String): JsonNode =
    get("services").single { it.get("name").asString() == name }

class SnapshotRouteTest :
    DescribeSpec({
        describe("GET /api/cockpit/snapshot") {
            it("answers each idea under the service its subject key names, with no features") {
                val view =
                    FakeLatestView(
                        listOf(
                            latest(2, IDEA, "idea", IDEA_BODY, LATER),
                            latest(3, OTHER_IDEA, "idea", IDEA_BODY),
                        )
                    )

                val answer = MAPPER.readTree(perform(view).response.contentAsString)

                answer.get("generatedAt").asString() shouldBe LATER
                answer.service("undercurrent").get("ideas").single() shouldBe
                    MAPPER.readTree(IDEA_BODY)
                answer.service("undercurrent").get("features").size() shouldBe 0
                answer.service("undercurrent").get("uptime").size() shouldBe 0
                answer.service("delivery-probe").get("ideas").size() shouldBe 1
            }

            it("answers each plan with its steps, and a step's lastChange as null") {
                val step =
                    latest(
                        5,
                        STEP,
                        "planstep",
                        """
                        {"planKey":"$PLAN","alias":"read-route","title":"Read route",
                         "state":"building","blockedCause":null,"replaces":null}
                        """
                            .trimIndent(),
                    )

                val answer =
                    MAPPER.readTree(
                        perform(FakeLatestView(listOf(PLAN_RECORD, step))).response.contentAsString
                    )

                val plan = answer.get("plans").single()
                plan.get("service").asString() shouldBe "undercurrent"
                plan.get("purpose").asString() shouldBe "ship"
                val answered = plan.get("steps").single()
                answered.get("alias").asString() shouldBe "read-route"
                answered.get("subjectKey").asString() shouldBe STEP
                answered.get("lastChange").isNull shouldBe true
                answered.has("planKey") shouldBe false
            }

            it("answers the no-data body when the latest view holds no record") {
                val answer =
                    MAPPER.readTree(perform(FakeLatestView(emptyList())).response.contentAsString)

                answer shouldBe MAPPER.readTree("""{"generatedAt":null,"services":[],"plans":[]}""")
            }

            it("copies no token and no private path from a plan step into the answer") {
                val step =
                    latest(
                        6,
                        STEP,
                        "planstep",
                        """
                        {"planKey":"$PLAN","alias":"a","title":"t","state":"queued",
                         "blockedCause":null,"replaces":null,
                         "token":"ghp_example","path":"/home/agent/secret"}
                        """
                            .trimIndent(),
                    )

                val text =
                    perform(FakeLatestView(listOf(PLAN_RECORD, step))).response.contentAsString

                MAPPER.readTree(text)
                    .get("plans")
                    .single()
                    .get("steps")
                    .single()
                    .get("alias")
                    .asString() shouldBe "a"
                text shouldNotContain "ghp_example"
                text shouldNotContain "/home/agent"
            }

            it("answers 404 and reads no record while the flag is off") {
                val view = FakeLatestView(listOf(latest(2, IDEA, "idea", IDEA_BODY)))

                perform(view, flagState = null).response.status shouldBe 404
                view.reads shouldBe 0
            }

            it("answers 503 while no database is configured for the records") {
                perform(view = null).response.status shouldBe 503
            }
        }
    })

class SnapshotRouteSignInTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeSpec {
            context =
                startApp(
                    "GOLDEN_PATH_SIGNIN=true",
                    "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                    "OIDC_CLIENT_ID=golden-path",
                    "OIDC_CLIENT_SECRET=test-only-secret-value",
                )
        }
        afterSpec { context.close() }

        describe("GET /api/cockpit/snapshot with sign-in on") {
            it("refuses a request without sign-in") {
                context.get(ROUTE).statusCode() shouldBe 302
            }
        }
    })

class JdbcLatestViewTest :
    DescribeSpec({
        describe("JdbcLatestView") {
            it("returns only the newest record of each subject") {
                val database = PostgresForTests.migratedDatabase()
                DriverManager.getConnection(database.url, database.username, database.password)
                    .use { connection ->
                        connection.createStatement().use { statement ->
                            statement.execute("INSERT INTO subject (subjectKey) VALUES ('$IDEA')")
                            statement.execute(
                                """
                                INSERT INTO record (subjectKey, kind, body, schemaVersion,
                                    observedAt, source, sourceVersion)
                                VALUES ('$IDEA', 'idea', '{"title":"old"}', 1, '$OBSERVED', 'cockpit', '1'),
                                       ('$IDEA', 'idea', '{"title":"new"}', 1, '$LATER', 'cockpit', '1')
                                """
                                    .trimIndent()
                            )
                        }
                    }

                withPool(database) { pool ->
                    val records = JdbcLatestView(pool).all()

                    records.size shouldBe 1
                    records.single().body.get("title").asString() shouldBe "new"
                    records.single().observedAt shouldBe Instant.parse(LATER)
                }
            }
        }
    })

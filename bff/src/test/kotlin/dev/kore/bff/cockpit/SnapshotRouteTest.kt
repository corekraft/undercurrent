package dev.kore.bff.cockpit

import dev.kore.bff.Application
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
import java.util.function.Supplier
import org.springframework.beans.factory.config.BeanDefinitionCustomizer
import org.springframework.boot.builder.SpringApplicationBuilder
import org.springframework.context.ApplicationContextInitializer
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.context.support.GenericApplicationContext
import org.springframework.test.web.servlet.MvcResult
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode

private const val ROUTE = "/api/cockpit/snapshot"
private const val FLAG_ON = """{"undercurrent.cockpit-snapshot":true}"""
private const val OBSERVED = "2026-12-16T10:00:00Z"
private const val LATER = "2026-12-16T12:00:00Z"
private const val POSTED = "2026-12-16T12:05:00Z"
private const val STEP_TWO = "undercurrent:planstep:01JZ8Q3K5M7N9P2R4T6V8W0X2E"
private const val STEP_GONE = "undercurrent:planstep:01JZ8Q3K5M7N9P2R4T6V8W0X2F"
private const val IDEA = "undercurrent:idea:01JZ8Q3K5M7N9P2R4T6V8W0X2A"
private const val OTHER_IDEA = "delivery-probe:idea:01JZ8Q3K5M7N9P2R4T6V8W0X2D"
private const val PLAN = "undercurrent:plan:01JZ8Q3K5M7N9P2R4T6V8W0X2B"
private const val STEP = "undercurrent:planstep:01JZ8Q3K5M7N9P2R4T6V8W0X2C"
private const val IDEA_BODY =
    """{"title":"Ship the read route","flag":null,"stage":"building","state":"building","blocked":null,"moneyAsk":false}"""
private const val FULL_IDEA =
    """{"title":"Ship the read route","flag":null,"stage":"building","state":"building","blocked":null,"moneyAsk":false,"subjectKey":"$IDEA","lastChange":null,"goal":"g","aliases":[],"fileGone":false,"replaces":null}"""
private val MAPPER = ObjectMapper()

private class FakeLatestView(
    private val records: List<LatestRecord>,
    private val lastPostAt: Instant? = Instant.parse(POSTED),
) : LatestView {
    var reads = 0

    override fun read(): Latest {
        reads += 1
        return Latest(records, lastPostAt)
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
    latest(
        4,
        PLAN,
        "plan",
        """{"service":"undercurrent","purpose":"ship","source":{"file":"plan.md","version":"1"},""" +
            """"stepKeys":["$STEP"]}""",
    )

private fun stepRecord(
    id: Long,
    key: String,
    alias: String,
) =
    latest(
        id,
        key,
        "planstep",
        """{"planKey":"$PLAN","alias":"$alias","title":"t","state":"now","blockedCause":null,""" +
            """"replaces":null,"link":null,"proofLink":null}""",
    )

private const val LAST_CHECK = "2026-12-16T09:59:00Z"

private fun uptimeDay(
    id: Long,
    service: String,
    env: String,
    date: String,
    downMinutes: Int,
    state: String = "up",
    deploys: String = "null",
    at: String = OBSERVED,
) =
    latest(
        id,
        "$service:uptimeday:$env:$date",
        "uptimeday",
        """{"service":"$service","env":"$env","date":"$date","upMinutes":${1440 - downMinutes},""" +
            """"downMinutes":$downMinutes,"state":"$state","lastRecord":"$LAST_CHECK",""" +
            """"deploys":$deploys}""",
        at,
    )

private fun snapshotOf(records: List<LatestRecord>): JsonNode =
    MAPPER.readTree(perform(FakeLatestView(records)).response.contentAsString)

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
                            PLAN_RECORD,
                            latest(2, IDEA, "idea", IDEA_BODY, LATER),
                            latest(3, OTHER_IDEA, "idea", IDEA_BODY),
                        )
                    )

                val answer = MAPPER.readTree(perform(view).response.contentAsString)

                answer.get("generatedAt").asString() shouldBe LATER
                val idea = answer.service("undercurrent").get("ideas").single() as ObjectNode
                idea.get("asOf").asString() shouldBe POSTED
                idea.deepCopy().apply { remove("asOf") } shouldBe MAPPER.readTree(IDEA_BODY)
                answer.service("undercurrent").get("features").size() shouldBe 0
                answer.service("undercurrent").get("uptime").size() shouldBe 0
                answer.service("delivery-probe").get("ideas").size() shouldBe 1
            }

            it("answers each plan with its steps, and a step's lastChange as null") {
                val step = stepRecord(5, STEP, "read-route")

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
                answered.get("link").isNull shouldBe true
                answered.get("proofLink").isNull shouldBe true
                answered.has("planKey") shouldBe false
            }

            it("answers a service that has only a plan, with no ideas, no features and no uptime") {
                val records = listOf(PLAN_RECORD, stepRecord(5, STEP, "read-route"))

                val answer =
                    MAPPER.readTree(perform(FakeLatestView(records)).response.contentAsString)

                answer.get("services") shouldBe
                    MAPPER.readTree(
                        """[{"name":"undercurrent","ideas":[],"features":[],"uptime":{}}]"""
                    )
            }

            it("answers a service once, with its idea, when it has both an idea and a plan") {
                val records =
                    listOf(
                        PLAN_RECORD,
                        stepRecord(5, STEP, "read-route"),
                        latest(2, IDEA, "idea", IDEA_BODY),
                    )

                val answer =
                    MAPPER.readTree(perform(FakeLatestView(records)).response.contentAsString)

                answer.get("services").toList().map { it.get("name").asString() } shouldBe
                    listOf("undercurrent")
                answer.service("undercurrent").get("ideas").size() shouldBe 1
            }

            it(
                "answers the services of the ideas and of the plans by name, whatever the record order"
            ) {
                val otherPlan =
                    latest(
                        8,
                        "billing:plan:b.md",
                        "plan",
                        """{"service":"billing","purpose":"p","source":{"file":"b.md","version":"1"},"stepKeys":[]}""",
                    )
                val records =
                    listOf(PLAN_RECORD, otherPlan, latest(3, OTHER_IDEA, "idea", IDEA_BODY))

                val answer =
                    MAPPER.readTree(perform(FakeLatestView(records)).response.contentAsString)

                answer.get("services").toList().map { it.get("name").asString() } shouldBe
                    listOf("billing", "delivery-probe", "undercurrent")
            }

            it("answers the steps in the order the plan names them, and not a step it dropped") {
                val plan =
                    latest(
                        4,
                        PLAN,
                        "plan",
                        """{"service":"undercurrent","purpose":"ship","source":{"file":"p.md","version":"1"},""" +
                            """"stepKeys":["$STEP_TWO","$STEP"]}""",
                    )
                val records =
                    listOf(
                        plan,
                        stepRecord(5, STEP, "one"),
                        stepRecord(6, STEP_TWO, "two"),
                        stepRecord(7, STEP_GONE, "gone"),
                    )

                val answer =
                    MAPPER.readTree(perform(FakeLatestView(records)).response.contentAsString)

                answer.get("plans").single().get("steps").toList().map {
                    it.get("alias").asString()
                } shouldBe listOf("two", "one")
            }

            it(
                "answers observedAt as the time of the last post, and every field the schema requires"
            ) {
                val records =
                    listOf(
                        PLAN_RECORD,
                        stepRecord(5, STEP, "read-route"),
                        latest(2, IDEA, "idea", FULL_IDEA, LATER),
                    )

                val answer =
                    MAPPER.readTree(perform(FakeLatestView(records)).response.contentAsString)

                answer.get("observedAt").asString() shouldBe POSTED
                SchemaCheck.check(answer) shouldBe emptyList()
            }

            it(
                "answers 404 when the latest view holds no plan record, so the page keeps the file"
            ) {
                perform(FakeLatestView(listOf(latest(2, IDEA, "idea", IDEA_BODY))))
                    .response
                    .status shouldBe 404
                perform(FakeLatestView(emptyList())).response.status shouldBe 404
            }

            it("answers 404 when a plan is stored and no post time is known") {
                perform(FakeLatestView(listOf(PLAN_RECORD), lastPostAt = null))
                    .response
                    .status shouldBe 404
            }

            it("copies no token and no private path from a plan step into the answer") {
                val step =
                    latest(
                        6,
                        STEP,
                        "planstep",
                        """
                        {"planKey":"$PLAN","alias":"a","title":"t","state":"now",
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

            it(
                "answers each environment's state, last record, deploys and as-of from its newest record"
            ) {
                val records =
                    listOf(
                        PLAN_RECORD,
                        uptimeDay(10, "undercurrent", "prod", "2026-12-15", 0, at = OBSERVED),
                        uptimeDay(
                            11,
                            "undercurrent",
                            "prod",
                            "2026-12-16",
                            30,
                            state = "down",
                            deploys = """{"count":2,"downNear":1}""",
                            at = LATER,
                        ),
                        uptimeDay(12, "undercurrent", "nonprod", "2026-12-16", 0),
                    )

                val answer = snapshotOf(records)

                val uptime = answer.service("undercurrent").get("uptime")
                val prod = uptime.get("prod")
                prod.get("state").asString() shouldBe "down"
                prod.get("lastRecord").asString() shouldBe LAST_CHECK
                prod.get("deploys") shouldBe MAPPER.readTree("""{"count":2,"downNear":1}""")
                prod.get("asOf").asString() shouldBe LATER
                uptime.get("nonprod").get("state").asString() shouldBe "up"
                SchemaCheck.check(answer) shouldBe emptyList()
            }

            it("answers the strip with the newest 14 days of an environment, sorted by date") {
                val days =
                    (1..16).map { day ->
                        uptimeDay(
                            20L + day,
                            "undercurrent",
                            "prod",
                            "2026-12-%02d".format(day),
                            0,
                        )
                    }

                val strip =
                    snapshotOf(listOf(PLAN_RECORD) + days.reversed())
                        .service("undercurrent")
                        .get("uptime")
                        .get("prod")
                        .get("strip")

                strip.toList().map { it.get("date").asString() } shouldBe
                    (3..16).map { "2026-12-%02d".format(it) }
                strip.first() shouldBe
                    MAPPER.readTree("""{"date":"2026-12-03","upMinutes":1440,"downMinutes":0}""")
            }

            it("answers worstDay as the day of the strip with the most down minutes") {
                val records =
                    listOf(
                        PLAN_RECORD,
                        uptimeDay(10, "undercurrent", "prod", "2026-12-14", 5),
                        uptimeDay(11, "undercurrent", "prod", "2026-12-15", 90),
                        uptimeDay(12, "undercurrent", "prod", "2026-12-16", 10),
                    )

                val worst =
                    snapshotOf(records)
                        .service("undercurrent")
                        .get("uptime")
                        .get("prod")
                        .get("worstDay")

                worst shouldBe MAPPER.readTree("""{"date":"2026-12-15","downMinutes":90}""")
            }

            it("answers worstDay as null when every day of the strip has zero down minutes") {
                val records =
                    listOf(
                        PLAN_RECORD,
                        uptimeDay(10, "undercurrent", "prod", "2026-12-15", 0),
                        uptimeDay(11, "undercurrent", "prod", "2026-12-16", 0),
                    )

                val worst =
                    snapshotOf(records)
                        .service("undercurrent")
                        .get("uptime")
                        .get("prod")
                        .get("worstDay")

                worst.isNull shouldBe true
            }

            it("answers a service's uptime only from the records whose body names that service") {
                val records =
                    listOf(
                        PLAN_RECORD,
                        uptimeDay(10, "billing", "prod", "2026-12-16", 60),
                    )

                snapshotOf(records).service("undercurrent").get("uptime") shouldBe
                    MAPPER.readTree("{}")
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

private val SIGNED_OUT_VIEW = FakeLatestView(listOf(PLAN_RECORD, stepRecord(5, STEP, "read-route")))

private val FLAG_ON_AND_COUNTING_VIEW =
    ApplicationContextInitializer<GenericApplicationContext> { context ->
        context.registerBean(
            "snapshotFlagOn",
            FlagStates::class.java,
            Supplier { FlagStates { FLAG_ON } },
            BeanDefinitionCustomizer {
                it.isPrimary = true
            },
        )
        context.registerBean("countingView", LatestView::class.java, Supplier { SIGNED_OUT_VIEW })
    }

class SnapshotRouteSignedOutTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeSpec {
            context =
                SpringApplicationBuilder(Application::class.java)
                    .initializers(FLAG_ON_AND_COUNTING_VIEW)
                    .properties(
                        "spring.jmx.enabled=false",
                        "GOLDEN_PATH_SIGNIN=true",
                        "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                        "OIDC_CLIENT_ID=golden-path",
                        "OIDC_CLIENT_SECRET=test-only-secret-value",
                    )
                    .run("--server.port=0")
        }
        afterSpec { context.close() }

        describe("GET /api/cockpit/snapshot with the snapshot flag on and sign-in on") {
            it("sends a signed-out request to sign-in and reads and answers no record") {
                val response = context.get(ROUTE)

                response.statusCode() shouldBe 302
                response.headers().firstValue("Location").orElse("") shouldNotContain ROUTE
                response.body() shouldNotContain "read-route"
                SIGNED_OUT_VIEW.reads shouldBe 0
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
                    val records = JdbcLatestView(pool).read().records

                    records.size shouldBe 1
                    records.single().body.get("title").asString() shouldBe "new"
                    records.single().observedAt shouldBe Instant.parse(LATER)
                }
            }

            it("returns the time of the last post from the heartbeat, and null before any post") {
                val database = PostgresForTests.migratedDatabase()
                withPool(database) { pool -> JdbcLatestView(pool).read().lastPostAt shouldBe null }
                DriverManager.getConnection(database.url, database.username, database.password)
                    .use { connection ->
                        connection.createStatement().use {
                            it.execute("INSERT INTO heartbeat VALUES ('cockpit', '$POSTED')")
                        }
                    }

                withPool(database) { pool ->
                    JdbcLatestView(pool).read().lastPostAt shouldBe Instant.parse(POSTED)
                }
            }
        }
    })

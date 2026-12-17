package dev.kore.bff.cockpit

import dev.kore.bff.PostgresForTests
import dev.kore.bff.flags.FlagStates
import dev.kore.bff.withPool
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.io.File
import java.time.Instant
import javax.sql.DataSource
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ArrayNode
import tools.jackson.databind.node.ObjectNode

private const val FIRST_POST = "2026-12-16T10:00:00Z"
private const val SECOND_POST = "2026-12-16T10:10:00Z"
private const val THIRD_POST = "2026-12-16T10:20:00Z"
private const val DROPPED_STEP = 3
private const val ALL_ON =
    """{"undercurrent.cockpit-ingest":true,"undercurrent.cockpit-records":true,"undercurrent.cockpit-snapshot":true}"""
private val MAPPER = ObjectMapper()
private val ANSWER_OF_FIRST_POST =
    MAPPER.readTree(File("../frontend/src/fixtures/answer-plan-undercurrent.json"))

private fun planPost(observedAt: String): ObjectNode =
    (MAPPER.readTree(File("../schema/fixtures/plan-undercurrent.json")) as ObjectNode).apply {
        put("observedAt", observedAt)
    }

private fun ObjectNode.steps(): ArrayNode = get("plans").get(0).get("steps") as ArrayNode

private fun DataSource.readAnswer(flags: FlagStates): JsonNode =
    MockMvcBuilders.standaloneSetup(SnapshotController(JdbcLatestView(this), flags))
        .build()
        .perform(get(SNAPSHOT_PATH))
        .andReturn()
        .response
        .contentAsString
        .let { MAPPER.readTree(it) }

private fun DataSource.recordCount(): Long = connection.use { connection ->
    connection.createStatement().use { statement ->
        statement.executeQuery("SELECT COUNT(*) FROM record").use {
            it.next()
            it.getLong(1)
        }
    }
}

class PlanStoreEndToEndTest :
    DescribeSpec({
        describe("the plan of a posted snapshot, against a real PostgreSQL") {
            it(
                "is read back as posted, adds no record when posted again, and loses a step that left the plan"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val flags = FlagStates { ALL_ON }
                var clock = Instant.parse(FIRST_POST)

                withPool(database) { pool ->
                    val route = IngestRoute(SnapshotRecordAppender(pool, flags) { clock })

                    val first = planPost(FIRST_POST)
                    route.post(first).httpStatus shouldBe 202

                    val firstAnswer = pool.readAnswer(flags)
                    firstAnswer.get("plans") shouldBe first.get("plans")
                    firstAnswer.get("services") shouldBe first.get("services")
                    firstAnswer shouldBe ANSWER_OF_FIRST_POST
                    firstAnswer.get("observedAt").asString() shouldBe FIRST_POST
                    SchemaCheck.check(firstAnswer) shouldBe emptyList()
                    val storedAfterFirst = pool.recordCount()
                    storedAfterFirst shouldBe 1 + first.steps().size()

                    clock = Instant.parse(SECOND_POST)
                    route.post(planPost(SECOND_POST)).httpStatus shouldBe 202

                    pool.recordCount() shouldBe storedAfterFirst
                    pool.readAnswer(flags).get("observedAt").asString() shouldBe SECOND_POST
                    pool.readAnswer(flags).get("plans") shouldBe first.get("plans")

                    clock = Instant.parse(THIRD_POST)
                    val shortened = planPost(THIRD_POST)
                    val dropped = shortened.steps().remove(DROPPED_STEP)
                    route.post(shortened).httpStatus shouldBe 202

                    val thirdAnswer = pool.readAnswer(flags)
                    thirdAnswer.get("plans") shouldBe shortened.get("plans")
                    thirdAnswer.get("services") shouldBe shortened.get("services")
                    val keys =
                        thirdAnswer.get("plans").get(0).get("steps").toList().map {
                            it.get("subjectKey").asString()
                        }
                    (dropped.get("subjectKey").asString() in keys) shouldBe false
                    keys.size shouldBe first.steps().size() - 1
                }
            }
        }
    })

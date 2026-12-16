package dev.kore.bff.cockpit

import dev.kore.bff.PostgresForTests
import dev.kore.bff.TestDatabase
import dev.kore.bff.flags.FlagStates
import dev.kore.bff.withPool
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.io.File
import java.sql.DriverManager
import java.time.Instant
import javax.sql.DataSource
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode

private const val FIRST_OBSERVED = "2026-12-16T10:00:00Z"
private const val LATER_OBSERVED = "2026-12-16T12:00:00Z"
private const val IDEA_TWO = "undercurrent:idea:01JZ8Q3K5M7N9P2R4T6V8W0X2A"
private val RECORDS_ON = """{"$RECORDS_FLAG":true}"""
private val RECORDS_OFF = """{"$RECORDS_FLAG":false}"""

private fun allWell(): ObjectNode =
    ObjectMapper().readTree(File("../schema/fixtures/all-well.json")) as ObjectNode

private fun ObjectNode.observedAt(at: String): ObjectNode = put("observedAt", at)

private fun ObjectNode.withIdeaStage(
    index: Int,
    stage: String,
): ObjectNode = also {
    (it.get("services").get(0).get("ideas").get(index) as ObjectNode).put("stage", stage)
}

private fun ObjectNode.withEveryAsOf(at: String): ObjectNode = also { snapshot ->
    snapshot.get("services").forEach { service ->
        (service.get("ideas") + service.get("features")).forEach { item ->
            (item as ObjectNode).put("asOf", at)
        }
    }
}

private operator fun JsonNode.plus(other: JsonNode): List<JsonNode> = toList() + other.toList()

private fun appenderOn(
    pool: DataSource,
    flags: String = RECORDS_ON,
    at: () -> Instant = { Instant.parse(FIRST_OBSERVED) },
): SnapshotRecordAppender = SnapshotRecordAppender(pool, FlagStates(readStateFile = { flags }), at)

private fun TestDatabase.rows(sql: String): List<List<String?>> =
    DriverManager.getConnection(url, username, password).use { connection ->
        connection.createStatement().use { statement ->
            statement.executeQuery(sql).use { results ->
                buildList {
                    while (results.next()) {
                        add((1..results.metaData.columnCount).map { results.getString(it) })
                    }
                }
            }
        }
    }

private fun TestDatabase.recordCount(): Long = rows("SELECT COUNT(*) FROM record")[0][0]!!.toLong()

private fun TestDatabase.latestStage(subjectKey: String): String? =
    rows(
            "SELECT body->>'stage' FROM record WHERE subjectKey = '$subjectKey' " +
                "ORDER BY recordId DESC LIMIT 1"
        )
        .single()
        .single()

private fun TestDatabase.heartbeatEpochSeconds(): String? =
    rows("SELECT EXTRACT(EPOCH FROM lastPostAt)::BIGINT FROM heartbeat").single().single()

class SnapshotRecordAppenderTest :
    DescribeSpec({
        describe("SnapshotRecordAppender") {
            it("appends one record for each subject that a first post names") {
                val database = PostgresForTests.migratedDatabase()

                withPool(database) { pool -> appenderOn(pool).append(SnapshotPost(allWell())) }

                database.recordCount() shouldBe 4
            }

            it(
                "appends nothing when a repeated snapshot changes only its observation and as-of stamps"
            ) {
                val database = PostgresForTests.migratedDatabase()

                withPool(database) { pool ->
                    val appender = appenderOn(pool)
                    appender.append(SnapshotPost(allWell()))
                    appender.append(
                        SnapshotPost(
                            allWell().observedAt(LATER_OBSERVED).withEveryAsOf(LATER_OBSERVED)
                        )
                    )
                }

                database.recordCount() shouldBe 4
            }

            it(
                "appends one record for the one subject whose content changed, and none for the others"
            ) {
                val database = PostgresForTests.migratedDatabase()

                withPool(database) { pool ->
                    val appender = appenderOn(pool)
                    appender.append(SnapshotPost(allWell()))
                    appender.append(
                        SnapshotPost(
                            allWell().observedAt(LATER_OBSERVED).withIdeaStage(1, "merged")
                        )
                    )
                }

                database.recordCount() shouldBe 5
                database.latestStage(IDEA_TWO) shouldBe "merged"
            }

            it("adds nothing when a retried post repeats the post it already stored") {
                val database = PostgresForTests.migratedDatabase()

                withPool(database) { pool ->
                    val appender = appenderOn(pool)
                    appender.append(SnapshotPost(allWell()))
                    appender.append(SnapshotPost(allWell()))
                }

                database.recordCount() shouldBe 4
            }

            it(
                "moves the heartbeat to the time of each post, including a post that changes no record"
            ) {
                val database = PostgresForTests.migratedDatabase()
                var postedAt = Instant.parse(FIRST_OBSERVED)

                withPool(database) { pool ->
                    val appender = appenderOn(pool) { postedAt }
                    appender.append(SnapshotPost(allWell()))
                    postedAt = Instant.parse(LATER_OBSERVED)
                    appender.append(SnapshotPost(allWell()))
                }

                database.heartbeatEpochSeconds() shouldBe
                    Instant.parse(LATER_OBSERVED).epochSecond.toString()
                database.rows("SELECT COUNT(*) FROM heartbeat")[0][0] shouldBe "1"
            }

            it(
                "accepts the post and writes neither a record nor a heartbeat while the records flag is off"
            ) {
                val database = PostgresForTests.migratedDatabase()

                val result =
                    withPool(database) { pool ->
                        appenderOn(pool, flags = RECORDS_OFF).append(SnapshotPost(allWell()))
                    }

                result shouldBe AppendResult.Appended
                database.recordCount() shouldBe 0
                database.rows("SELECT COUNT(*) FROM heartbeat")[0][0] shouldBe "0"
            }
        }
    })

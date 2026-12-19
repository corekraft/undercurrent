package dev.kore.bff.cockpit

import dev.kore.bff.PostgresForTests
import dev.kore.bff.TestDatabase
import dev.kore.bff.flags.FlagStates
import dev.kore.bff.records.SubjectKind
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

private const val RECORDS_ON_STATE = """{"undercurrent.cockpit-records":true}"""
private const val MANDATES_OBSERVED = "2026-12-16T10:00:00Z"
private const val LATER_OBSERVED = "2026-12-16T12:00:00Z"
private const val MANDATE_SECTION =
    """[{"name":"Undercurrent","label":"tier:now-1","tickets":{"closed":12,"total":20},""" +
        """"openPulls":2,"oldestOpenPullHours":30,"lastMergedAt":"2026-12-16T08:10:00Z"}]"""

private fun allWell(): ObjectNode =
    ObjectMapper().readTree(File("../schema/fixtures/all-well.json")) as ObjectNode

private fun withMandates(): ObjectNode =
    allWell().also { it.set("mandates", ObjectMapper().readTree(MANDATE_SECTION)) }

private fun TestDatabase.recordCount(): String =
    DriverManager.getConnection(url, username, password).use { connection ->
        connection.createStatement().use { statement ->
            statement.executeQuery("SELECT COUNT(*) FROM record").use { results ->
                results.next()
                results.getString(1)
            }
        }
    }

private fun TestDatabase.mandatesBody(): JsonNode? =
    DriverManager.getConnection(url, username, password).use { connection ->
        connection.createStatement().use { statement ->
            statement
                .executeQuery(
                    "SELECT body::text FROM record WHERE subjectKey = '$MANDATES_KEY' " +
                        "ORDER BY recordId DESC LIMIT 1"
                )
                .use { results ->
                    if (results.next()) ObjectMapper().readTree(results.getString(1)) else null
                }
        }
    }

private fun appenderOn(pool: DataSource): SnapshotRecordAppender =
    SnapshotRecordAppender(
        pool,
        FlagStates(readStateFile = { RECORDS_ON_STATE }),
        now = { Instant.parse(MANDATES_OBSERVED) },
    )

private fun mandateRecord(section: JsonNode): LatestRecord =
    LatestRecord(
        recordId = 1,
        subjectKey = MANDATES_KEY,
        kind = SubjectKind.MANDATES.wire,
        body = ObjectMapper().createObjectNode().set("mandates", section),
        observedAt = Instant.parse(MANDATES_OBSERVED),
    )

class MandatesSectionTest :
    DescribeSpec({
        describe("the mandates section of a snapshot") {
            it("stores the section as one record of its own, when the post holds one") {
                val database = PostgresForTests.migratedDatabase()

                withPool(database) { pool -> appenderOn(pool).append(SnapshotPost(withMandates())) }

                database.mandatesBody()?.get("mandates") shouldBe withMandates().get("mandates")
                database.recordCount() shouldBe "5"
            }

            it("stores no mandates record when the post holds no section") {
                val database = PostgresForTests.migratedDatabase()

                withPool(database) { pool -> appenderOn(pool).append(SnapshotPost(allWell())) }

                database.mandatesBody() shouldBe null
                database.recordCount() shouldBe "4"
            }

            it(
                "clears the stored section when a later post holds none, so the snapshot read serves none"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val later = allWell().also { it.put("observedAt", LATER_OBSERVED) }

                withPool(database) { pool ->
                    appenderOn(pool).append(SnapshotPost(withMandates()))
                    appenderOn(pool).append(SnapshotPost(later))
                    val latest = JdbcLatestView(pool).read()
                    SnapshotBuilder.build(latest.records, Instant.parse(LATER_OBSERVED))
                        .has("mandates") shouldBe false
                }
            }

            it("serves the section with the snapshot when a record holds one") {
                val section = ObjectMapper().readTree(MANDATE_SECTION)

                val answer =
                    SnapshotBuilder.build(
                        listOf(mandateRecord(section)),
                        Instant.parse(MANDATES_OBSERVED),
                    )

                answer.get("mandates") shouldBe section
            }

            it("serves no mandates field when no record holds the section") {
                val answer =
                    SnapshotBuilder.build(
                        listOf(
                            LatestRecord(
                                recordId = 2,
                                subjectKey = "undercurrent:idea:01JZ8Q3K5M7N9P2R4T6V8W0X2A",
                                kind = SubjectKind.IDEA.wire,
                                body = ObjectMapper().createObjectNode(),
                                observedAt = Instant.parse(MANDATES_OBSERVED),
                            )
                        ),
                        Instant.parse(MANDATES_OBSERVED),
                    )

                answer.has("mandates") shouldBe false
            }
        }
    })

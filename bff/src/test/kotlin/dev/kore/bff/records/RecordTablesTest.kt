package dev.kore.bff.records

import dev.kore.bff.PostgresForTests
import dev.kore.bff.TestDatabase
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.sql.Connection
import java.sql.DriverManager
import java.sql.SQLException
import java.sql.Types

private const val UNIQUE_VIOLATION = "23505"
private const val RETRIED_POST =
    "INSERT INTO record (subjectKey, kind, body, schemaVersion, observedAt, source, sourceVersion) " +
        "VALUES ('svc:idea:retry', 'idea', '{}'::jsonb, 1, '2026-12-16T10:00:00Z', 'cockpit', '1') " +
        "ON CONFLICT (subjectKey, source, sourceVersion, observedAt) DO NOTHING"

private fun TestDatabase.connect(): Connection =
    DriverManager.getConnection(url, username, password)

private fun Connection.execute(sql: String): Int = createStatement().use { it.executeUpdate(sql) }

private fun Connection.rows(sql: String): List<List<String?>> =
    createStatement().use { statement ->
        statement.executeQuery(sql).use { results ->
            buildList {
                while (results.next()) {
                    add((1..results.metaData.columnCount).map { results.getString(it) })
                }
            }
        }
    }

private fun Connection.addSubject(subjectKey: String) {
    prepareStatement("INSERT INTO subject (subjectKey) VALUES (?)").use {
        it.setString(1, subjectKey)
        it.executeUpdate()
    }
}

private fun Connection.addRecord(
    subjectKey: String,
    observed: String,
    sourceVersion: String = "1",
    supersedes: Long? = null,
): Long =
    prepareStatement(
            "INSERT INTO record (subjectKey, kind, body, schemaVersion, observedAt, source, " +
                "sourceVersion, supersedesId) VALUES (?, 'idea', '{}'::jsonb, 1, ?::timestamptz, " +
                "'cockpit', ?, ?) RETURNING recordId"
        )
        .use {
            it.setString(1, subjectKey)
            it.setString(2, observed)
            it.setString(3, sourceVersion)
            if (supersedes == null) it.setNull(4, Types.BIGINT) else it.setLong(4, supersedes)
            it.executeQuery().use { results ->
                results.next()
                results.getLong(1)
            }
        }

class RecordTablesTest :
    DescribeSpec({
        describe("the record tables on PostgreSQL") {
            describe("a correction") {
                it("is a new record that names the one it replaces") {
                    val database = PostgresForTests.migratedDatabase()
                    database.connect().use { owner ->
                        owner.addSubject("svc:idea:corrected")
                        val original = owner.addRecord("svc:idea:corrected", "2026-12-16T10:00:00Z")
                        val correction =
                            owner.addRecord(
                                "svc:idea:corrected",
                                "2026-12-16T12:00:00Z",
                                sourceVersion = "2",
                                supersedes = original,
                            )
                        owner.rows("SELECT COUNT(*) FROM record") shouldBe listOf(listOf("2"))
                        owner.rows(
                            "SELECT supersedesId FROM record WHERE recordId = $correction"
                        ) shouldBe listOf(listOf(original.toString()))
                    }
                }
            }

            describe("the unique rule") {
                it(
                    "refuses a second record with the same subject, source, version and observation time"
                ) {
                    val database = PostgresForTests.migratedDatabase()
                    database.connect().use { owner ->
                        owner.addSubject("svc:idea:dup")
                        owner.addRecord("svc:idea:dup", "2026-12-16T10:00:00Z")
                        shouldThrow<SQLException> {
                                owner.addRecord("svc:idea:dup", "2026-12-16T10:00:00Z")
                            }
                            .sqlState shouldBe UNIQUE_VIOLATION
                    }
                }

                it("adds nothing when a retried post repeats the same record") {
                    val database = PostgresForTests.migratedDatabase()
                    database.connect().use { owner ->
                        owner.addSubject("svc:idea:retry")
                        owner.execute(RETRIED_POST) shouldBe 1
                        owner.execute(RETRIED_POST) shouldBe 0
                        owner.rows("SELECT COUNT(*) FROM record") shouldBe listOf(listOf("1"))
                    }
                }
            }
        }
    })

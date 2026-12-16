package dev.kore.bff.cockpit

import dev.kore.bff.flags.FlagStates
import dev.kore.bff.records.SubjectKind
import java.security.MessageDigest
import java.time.Instant
import javax.sql.DataSource
import org.jdbi.v3.core.Handle
import org.jdbi.v3.core.Jdbi
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.node.ObjectNode

internal const val RECORDS_FLAG = "undercurrent.cockpit-records"

private const val SOURCE = "cockpit"
private const val AS_OF = "asOf"
private val MAPPER = JsonMapper.builder().build()

private const val INSERT_SUBJECT =
    "INSERT INTO subject (subjectKey) VALUES (:subjectKey) ON CONFLICT (subjectKey) DO NOTHING"

private const val LOCK_SUBJECT =
    "SELECT subjectKey FROM subject WHERE subjectKey = :subjectKey FOR UPDATE"

private const val NEWEST_RECORD =
    "SELECT recordId AS newest_id, CAST(body AS TEXT) AS newest_body FROM record " +
        "WHERE subjectKey = :subjectKey ORDER BY recordId DESC LIMIT 1"

private const val INSERT_RECORD =
    "INSERT INTO record (subjectKey, kind, body, schemaVersion, observedAt, source, sourceVersion, " +
        "supersedesId) VALUES (:subjectKey, :kind, CAST(:body AS JSONB), :schemaVersion, " +
        "CAST(:observedAt AS TIMESTAMPTZ), :source, :sourceVersion, :supersedesId) " +
        "ON CONFLICT (subjectKey, source, sourceVersion, observedAt) DO NOTHING"

private const val UPSERT_HEARTBEAT =
    "INSERT INTO heartbeat (source, lastPostAt) VALUES (:source, CAST(:postedAt AS TIMESTAMPTZ)) " +
        "ON CONFLICT (source) DO UPDATE SET lastPostAt = EXCLUDED.lastPostAt"

class SnapshotRecordAppender(
    dataSource: DataSource,
    private val flags: FlagStates,
    private val now: () -> Instant = { Instant.now() },
) : RecordAppender {
    private val jdbi: Jdbi = Jdbi.create(dataSource)

    override fun append(post: SnapshotPost): AppendResult {
        if (RECORDS_FLAG !in flags.onNames()) return AppendResult.Appended
        val observedAt = post.json.get("observedAt").asString()
        val schemaVersion = post.json.get("schemaVersion").asLong()
        jdbi.useTransaction<RuntimeException> { handle ->
            for (service in post.json.get("services")) {
                for (idea in service.get("ideas")) {
                    appendSubject(handle, idea, SubjectKind.IDEA, observedAt, schemaVersion)
                }
                for (feature in service.get("features")) {
                    appendSubject(handle, feature, SubjectKind.FLAG, observedAt, schemaVersion)
                }
            }
            handle
                .createUpdate(UPSERT_HEARTBEAT)
                .bind("source", SOURCE)
                .bind("postedAt", now().toString())
                .execute()
        }
        return AppendResult.Appended
    }

    private fun appendSubject(
        handle: Handle,
        item: JsonNode,
        kind: SubjectKind,
        observedAt: String,
        schemaVersion: Long,
    ) {
        val subjectKey = item.get("subjectKey").asString()
        val body = (item as ObjectNode).deepCopy().apply { remove(AS_OF) }
        handle.createUpdate(INSERT_SUBJECT).bind("subjectKey", subjectKey).execute()
        handle
            .createQuery(LOCK_SUBJECT)
            .bind("subjectKey", subjectKey)
            .mapTo(String::class.java)
            .one()
        val newest =
            handle
                .createQuery(NEWEST_RECORD)
                .bind("subjectKey", subjectKey)
                .mapToMap()
                .findOne()
                .orElse(null)
        val newestId = newest?.get("newest_id")?.let { (it as Number).toLong() }
        val unchanged =
            newest != null &&
                digestOf(MAPPER.readTree(newest["newest_body"] as String)) == digestOf(body)
        if (unchanged) return
        handle
            .createUpdate(INSERT_RECORD)
            .bind("subjectKey", subjectKey)
            .bind("kind", kind.wire)
            .bind("body", MAPPER.writeValueAsString(body))
            .bind("schemaVersion", schemaVersion)
            .bind("observedAt", observedAt)
            .bind("source", SOURCE)
            .bind("sourceVersion", schemaVersion.toString())
            .bindByType("supersedesId", newestId, Long::class.javaObjectType)
            .execute()
    }

    private fun digestOf(body: JsonNode): String {
        val text = MAPPER.writeValueAsString(sortedKeys(body))
        return MessageDigest.getInstance("SHA-256")
            .digest(text.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
    }

    private fun sortedKeys(node: JsonNode): JsonNode =
        when {
            node.isObject -> {
                MAPPER.createObjectNode().also { sorted ->
                    node
                        .properties()
                        .sortedBy { it.key }
                        .forEach { (name, value) ->
                            sorted.set(name, sortedKeys(value))
                        }
                }
            }

            node.isArray -> {
                MAPPER.createArrayNode().also { sorted ->
                    node.forEach { sorted.add(sortedKeys(it)) }
                }
            }

            else -> {
                node
            }
        }
}

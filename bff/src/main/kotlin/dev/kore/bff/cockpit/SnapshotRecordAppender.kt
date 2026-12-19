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

internal const val COCKPIT_SOURCE = "cockpit"

internal const val MANDATES_KEY = "undercurrent:mandates"

private const val RECORDS_OFF =
    "The ingest is on and the records flag is off, so nothing is stored. " +
        "Turn on $RECORDS_FLAG."
private const val AS_OF = "asOf"
private val MAPPER = JsonMapper.builder().build()
private val PLAN_FIELDS = listOf("service", "purpose", "source")
private val STEP_FIELDS =
    listOf("alias", "title", "state", "blockedCause", "replaces", "link", "proofLink")

private data class Posted(
    val observedAt: String,
    val schemaVersion: Long,
)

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
        if (RECORDS_FLAG !in flags.onNames()) return AppendResult.Unavailable(RECORDS_OFF)
        val posted =
            Posted(post.json.get("observedAt").asString(), post.json.get("schemaVersion").asLong())
        jdbi.useTransaction<RuntimeException> { handle ->
            for (service in post.json.get("services")) {
                for (idea in service.get("ideas")) {
                    appendItem(handle, idea, SubjectKind.IDEA, posted)
                }
                for (feature in service.get("features")) {
                    appendItem(handle, feature, SubjectKind.FLAG, posted)
                }
            }
            for (plan in post.json.get("plans")) appendPlan(handle, plan, posted)
            val mandates = post.json.get("mandates")
            if (mandates == null) {
                clearMandates(handle, posted)
            } else {
                appendMandates(handle, mandates, posted)
            }
            handle
                .createUpdate(UPSERT_HEARTBEAT)
                .bind("source", COCKPIT_SOURCE)
                .bind("postedAt", now().toString())
                .execute()
        }
        return AppendResult.Appended
    }

    private fun appendItem(
        handle: Handle,
        item: JsonNode,
        kind: SubjectKind,
        posted: Posted,
    ) {
        val body = (item as ObjectNode).deepCopy().apply { remove(AS_OF) }
        appendSubject(handle, item.get("subjectKey").asString(), body, kind, posted)
    }

    // Each post replaces the section. A post with none clears the stored one with an empty record.
    // That record is written only when a section is stored, so a store with none stays empty.
    private fun clearMandates(
        handle: Handle,
        posted: Posted,
    ) {
        val stored =
            handle.createQuery(NEWEST_RECORD).bind("subjectKey", MANDATES_KEY).mapToMap().findOne()
        if (stored.isPresent) {
            appendSubject(
                handle,
                MANDATES_KEY,
                MAPPER.createObjectNode(),
                SubjectKind.MANDATES,
                posted,
            )
        }
    }

    private fun appendMandates(
        handle: Handle,
        mandates: JsonNode,
        posted: Posted,
    ) {
        val body = MAPPER.createObjectNode().set("mandates", mandates)
        appendSubject(handle, MANDATES_KEY, body, SubjectKind.MANDATES, posted)
    }

    // A plan record names its steps in order, and each step record names its plan. A step that
    // left the plan has no name in the new plan record, so the read answer no longer holds it.
    private fun appendPlan(
        handle: Handle,
        plan: JsonNode,
        posted: Posted,
    ) {
        val planKey =
            "${plan.get("service").asString()}:plan:${plan.get("source").get("file").asString()}"
        val steps = plan.get("steps")
        for (step in steps) {
            val body = MAPPER.createObjectNode().put("planKey", planKey)
            STEP_FIELDS.forEach { body.set(it, step.get(it)) }
            appendSubject(
                handle,
                step.get("subjectKey").asString(),
                body,
                SubjectKind.PLANSTEP,
                posted,
            )
        }
        val body = MAPPER.createObjectNode()
        PLAN_FIELDS.forEach { body.set(it, plan.get(it)) }
        val keys = body.putArray("stepKeys")
        steps.forEach { keys.add(it.get("subjectKey").asString()) }
        appendSubject(handle, planKey, body, SubjectKind.PLAN, posted)
    }

    private fun appendSubject(
        handle: Handle,
        subjectKey: String,
        body: ObjectNode,
        kind: SubjectKind,
        posted: Posted,
    ) {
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
            .bind("schemaVersion", posted.schemaVersion)
            .bind("observedAt", posted.observedAt)
            .bind("source", COCKPIT_SOURCE)
            .bind("sourceVersion", posted.schemaVersion.toString())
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

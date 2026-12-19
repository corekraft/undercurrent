package dev.kore.bff.cockpit

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import dev.kore.bff.events.EventDatabaseCondition
import dev.kore.bff.flags.FlagStates
import dev.kore.bff.records.SubjectKind
import dev.kore.bff.session.SessionStoreSettings
import java.sql.ResultSet
import java.time.Instant
import java.time.OffsetDateTime
import javax.sql.DataSource
import org.jdbi.v3.core.Jdbi
import org.jdbi.v3.core.mapper.RowMapper
import org.jdbi.v3.core.transaction.TransactionIsolationLevel
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Conditional
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.node.NullNode
import tools.jackson.databind.node.ObjectNode

internal const val SNAPSHOT_FLAG = "undercurrent.cockpit-snapshot"
internal const val SNAPSHOT_PATH = "/api/cockpit/snapshot"

private val MAPPER: ObjectMapper = JsonMapper.builder().build()
private val PLAN_FIELDS = listOf("service", "purpose", "source")
private val STEP_FIELDS =
    listOf("alias", "title", "state", "blockedCause", "replaces", "link", "proofLink")
private val STRIP_FIELDS = listOf("date", "upMinutes", "downMinutes")
private const val STRIP_DAYS = 14

// The newest record of each subject, which the record tables hold in full.
private const val LATEST_RECORDS =
    "SELECT DISTINCT ON (subjectKey) recordId, subjectKey, kind, CAST(body AS TEXT) AS body, " +
        "observedAt FROM record ORDER BY subjectKey, recordId DESC"

private const val LAST_POST = "SELECT lastPostAt FROM heartbeat WHERE source = :source"

data class LatestRecord(
    val recordId: Long,
    val subjectKey: String,
    val kind: String,
    val body: JsonNode,
    val observedAt: Instant,
)

data class Latest(
    val records: List<LatestRecord>,
    val lastPostAt: Instant?,
)

interface LatestView {
    fun read(): Latest
}

class JdbcLatestView(dataSource: DataSource) : LatestView {
    private val jdbi: Jdbi = Jdbi.create(dataSource)

    // One repeatable-read transaction, so the records and the post time come from one state.
    override fun read(): Latest =
        jdbi.inTransaction<Latest, RuntimeException>(TransactionIsolationLevel.REPEATABLE_READ) {
            handle ->
            Latest(
                handle.createQuery(LATEST_RECORDS).map(RowMapper { rs, _ -> latestOf(rs) }).list(),
                handle
                    .createQuery(LAST_POST)
                    .bind("source", COCKPIT_SOURCE)
                    .map(
                        RowMapper { rs, _ ->
                            rs.getObject(1, OffsetDateTime::class.java).toInstant()
                        }
                    )
                    .findOne()
                    .orElse(null),
            )
        }

    private fun latestOf(rs: ResultSet): LatestRecord =
        LatestRecord(
            recordId = rs.getLong("recordId"),
            subjectKey = rs.getString("subjectKey"),
            kind = rs.getString("kind"),
            body = MAPPER.readTree(rs.getString("body")),
            observedAt = rs.getObject("observedAt", OffsetDateTime::class.java).toInstant(),
        )
}

// Builds the snapshot layout from the latest view. An idea is copied as it is, with the time of the
// last post as its as-of, because each post names it again. A plan and a step take only the fields
// named for them, so nothing else of a record reaches the answer. An uptime takes the uptimeday
// records whose body names its service, and it holds no changes.
object SnapshotBuilder {
    fun build(
        records: List<LatestRecord>,
        lastPostAt: Instant,
    ): ObjectNode =
        MAPPER.createObjectNode().apply {
            put("schemaVersion", 1)
            put("observedAt", lastPostAt.toString())
            put("generatedAt", records.maxOf { it.observedAt }.toString())
            set(
                "services",
                services(records, lastPostAt),
            )
            set("plans", plans(records))
            putArray("changes")
            mandates(records)?.let { set("mandates", it) }
        }

    private fun mandates(records: List<LatestRecord>): JsonNode? =
        records.firstOrNull { it.kind == SubjectKind.MANDATES.wire }?.body?.get("mandates")

    // A service is named once, by an idea or by a plan, in the order of its name. A service that
    // has only a plan has no ideas, no features and no uptime, and the page still shows its card.
    private fun services(
        records: List<LatestRecord>,
        lastPostAt: Instant,
    ): JsonNode {
        val ideas =
            records
                .filter { it.kind == SubjectKind.IDEA.wire }
                .groupBy { it.subjectKey.substringBefore(':') }
        val planned =
            records
                .filter { it.kind == SubjectKind.PLAN.wire }
                .map { it.body.path("service").asString() }
        val uptimes =
            records
                .filter { it.kind == SubjectKind.UPTIMEDAY.wire }
                .groupBy { it.body.path("service").asString() }
        return MAPPER.createArrayNode().apply {
            (ideas.keys + planned).toSortedSet().forEach { name ->
                add(
                    MAPPER.createObjectNode().apply {
                        put("name", name)
                        set(
                            "ideas",
                            MAPPER.createArrayNode().apply {
                                ideas[name].orEmpty().forEach { add(withAsOf(it.body, lastPostAt)) }
                            },
                        )
                        putArray("features")
                        set("uptime", uptime(uptimes[name].orEmpty()))
                    }
                )
            }
        }
    }

    // One entry for each environment with a day. The strip keeps the newest 14 days. The state, the
    // last record, the deploys and the as-of come from the newest record of the environment.
    private fun uptime(days: List<LatestRecord>): ObjectNode =
        MAPPER.createObjectNode().apply {
            days
                .groupBy { it.body.path("env").asString() }
                .toSortedMap()
                .forEach { (env, rows) ->
                    set(env, environment(rows))
                }
        }

    private fun environment(rows: List<LatestRecord>): ObjectNode {
        val newest = rows.maxWith(compareBy<LatestRecord> { it.observedAt }.thenBy { it.recordId })
        val strip =
            rows.sortedBy { it.body.path("date").asString() }.takeLast(STRIP_DAYS).map { it.body }
        return MAPPER.createObjectNode().apply {
            set("state", newest.body.get("state") ?: NullNode.instance)
            set("lastRecord", newest.body.get("lastRecord") ?: NullNode.instance)
            set(
                "strip",
                MAPPER.createArrayNode().apply { strip.forEach { add(stripDay(it)) } },
            )
            set("worstDay", worstDay(strip))
            set("deploys", newest.body.get("deploys") ?: NullNode.instance)
            put("asOf", newest.observedAt.toString())
        }
    }

    private fun stripDay(day: JsonNode): ObjectNode =
        MAPPER.createObjectNode().apply {
            STRIP_FIELDS.forEach { set(it, day.get(it) ?: NullNode.instance) }
        }

    // The day with the most down minutes, the earliest of them when days tie. Null when no day has
    // a down minute, and a day whose down minutes are null is not counted.
    private fun worstDay(strip: List<JsonNode>): JsonNode {
        val worst =
            strip
                .filter { it.get("downMinutes")?.isInt == true }
                .maxByOrNull { it.get("downMinutes").intValue() }
        return if (worst == null || worst.get("downMinutes").intValue() == 0) {
            NullNode.instance
        } else {
            MAPPER.createObjectNode().apply {
                set("date", worst.get("date") ?: NullNode.instance)
                set("downMinutes", worst.get("downMinutes"))
            }
        }
    }

    private fun withAsOf(
        idea: JsonNode,
        lastPostAt: Instant,
    ): JsonNode = (idea as ObjectNode).deepCopy().put("asOf", lastPostAt.toString())

    private fun plans(records: List<LatestRecord>): JsonNode =
        MAPPER.createArrayNode().apply {
            val steps =
                records
                    .filter { it.kind == SubjectKind.PLANSTEP.wire }
                    .associateBy { it.subjectKey }
            records
                .filter { it.kind == SubjectKind.PLAN.wire }
                .forEach { plan ->
                    add(
                        MAPPER.createObjectNode().apply {
                            PLAN_FIELDS.forEach { set(it, plan.body.path(it)) }
                            set(
                                "steps",
                                MAPPER.createArrayNode().apply {
                                    plan.body
                                        .path("stepKeys")
                                        .mapNotNull { steps[it.asString()] }
                                        .filter {
                                            it.body.path("planKey").asString() == plan.subjectKey
                                        }
                                        .forEach { add(step(it)) }
                                },
                            )
                        }
                    )
                }
        }

    private fun step(step: LatestRecord): ObjectNode =
        MAPPER.createObjectNode().apply {
            STEP_FIELDS.forEach { set(it, step.body.get(it) ?: NullNode.instance) }
            put("subjectKey", step.subjectKey)
            putNull("lastChange")
        }
}

@RestController
class SnapshotController(
    private val view: LatestView?,
    private val states: FlagStates,
) {
    @GetMapping(SNAPSHOT_PATH)
    fun read(): ResponseEntity<JsonNode> =
        when {
            SNAPSHOT_FLAG !in states.onNames() -> ResponseEntity.notFound().build()

            // With no database URL there is no view, and the read answers 503 as the ingest does.
            view == null -> ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build()

            else -> answerOf(view.read())
        }

    // No plan record, or no post time, is no data: the answer is 404 and the page keeps the file.
    private fun answerOf(latest: Latest): ResponseEntity<JsonNode> {
        val postedAt = latest.lastPostAt
        val hasPlan = latest.records.any { it.kind == SubjectKind.PLAN.wire }
        return if (postedAt == null || !hasPlan) {
            ResponseEntity.notFound().build()
        } else {
            ResponseEntity.ok(SnapshotBuilder.build(latest.records, postedAt))
        }
    }
}

@Configuration(proxyBeanMethods = false)
class SnapshotConfiguration {
    @Bean
    @Conditional(EventDatabaseCondition::class)
    fun latestView(
        environment: Environment,
        hikariSettings: HikariConfig,
    ): LatestView {
        val settings = SessionStoreSettings.from { environment.getProperty(it) }
        val pool =
            HikariDataSource().apply {
                hikariSettings.copyStateTo(this)
                poolName = "cockpit-snapshot"
                jdbcUrl = settings.url
                username = settings.username
                password = settings.password()
            }
        return JdbcLatestView(pool)
    }
}

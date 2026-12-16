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
import tools.jackson.databind.node.ObjectNode

internal const val SNAPSHOT_FLAG = "undercurrent.cockpit-snapshot"
internal const val SNAPSHOT_PATH = "/api/cockpit/snapshot"

private val MAPPER: ObjectMapper = JsonMapper.builder().build()
private val PLAN_FIELDS = listOf("service", "purpose", "source")
private val STEP_FIELDS = listOf("alias", "title", "state", "blockedCause", "replaces")

// The newest record of each subject, which the record tables hold in full.
private const val LATEST_RECORDS =
    "SELECT DISTINCT ON (subjectKey) recordId, subjectKey, kind, CAST(body AS TEXT) AS body, " +
        "observedAt FROM record ORDER BY subjectKey, recordId DESC"

data class LatestRecord(
    val recordId: Long,
    val subjectKey: String,
    val kind: String,
    val body: JsonNode,
    val observedAt: Instant,
)

interface LatestView {
    fun all(): List<LatestRecord>
}

class JdbcLatestView(dataSource: DataSource) : LatestView {
    private val jdbi: Jdbi = Jdbi.create(dataSource)

    override fun all(): List<LatestRecord> =
        jdbi.withHandle<List<LatestRecord>, RuntimeException> { handle ->
            handle.createQuery(LATEST_RECORDS).map(RowMapper { rs, _ -> latestOf(rs) }).list()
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

// Builds the snapshot layout from the latest view. An idea is copied as it is. A plan and a step
// take only the fields named for them, so nothing else of a record reaches the answer.
object SnapshotBuilder {
    fun build(records: List<LatestRecord>): ObjectNode =
        MAPPER.createObjectNode().apply {
            put("generatedAt", records.maxOfOrNull { it.observedAt }?.toString())
            set("services", services(records.filter { it.kind == SubjectKind.IDEA.wire }))
            set("plans", plans(records))
        }

    private fun services(ideas: List<LatestRecord>): JsonNode =
        MAPPER.createArrayNode().apply {
            ideas
                .groupBy { it.subjectKey.substringBefore(':') }
                .forEach { (name, group) ->
                    add(
                        MAPPER.createObjectNode().apply {
                            put("name", name)
                            set(
                                "ideas",
                                MAPPER.createArrayNode().apply { group.forEach { add(it.body) } },
                            )
                            putArray("features")
                            putObject("uptime")
                        }
                    )
                }
        }

    private fun plans(records: List<LatestRecord>): JsonNode =
        MAPPER.createArrayNode().apply {
            val steps = records.filter { it.kind == SubjectKind.PLANSTEP.wire }
            records
                .filter { it.kind == SubjectKind.PLAN.wire }
                .forEach { plan ->
                    add(
                        MAPPER.createObjectNode().apply {
                            PLAN_FIELDS.forEach { set(it, plan.body.path(it)) }
                            set(
                                "steps",
                                MAPPER.createArrayNode().apply {
                                    steps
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
            STEP_FIELDS.forEach { set(it, step.body.path(it)) }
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

            else -> ResponseEntity.ok(SnapshotBuilder.build(view.all()))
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

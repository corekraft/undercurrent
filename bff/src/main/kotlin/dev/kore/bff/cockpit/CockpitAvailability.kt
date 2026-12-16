package dev.kore.bff.cockpit

import java.net.URI
import java.net.URLEncoder
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.charset.StandardCharsets
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

internal const val AVAILABILITY_FLAG = "undercurrent.cockpit-availability"
internal const val AVAILABILITY_PATH = "/api/cockpit/availability"
internal const val PROMETHEUS_VARIABLE = "COCKPIT_PROMETHEUS_URL"

private const val DEFAULT_PROMETHEUS = "http://prometheus-server.observability:80"
private const val HTTP_OK = 200
private const val MILLIS_PER_SECOND = 1000.0
private const val NAMESPACE_MATCH = "undercurrent--.*"
private const val AVAILABLE_METRIC = "kube_deployment_status_replicas_available"
private const val SPEC_METRIC = "kube_deployment_spec_replicas"
private val PARTS = listOf("undercurrent-bff", "undercurrent-frontend")
private val DEPLOYMENT_MATCH = PARTS.joinToString("|")
private val TIMEOUT: Duration = Duration.ofSeconds(2)
private val STALE_AFTER: Duration = Duration.ofMinutes(3)

object PrometheusAddress {
    fun from(lookup: (String) -> String?): String =
        lookup(PROMETHEUS_VARIABLE)?.takeIf { it.isNotBlank() } ?: DEFAULT_PROMETHEUS
}

enum class AvailabilityState(val wire: String) {
    UP("up"),
    DOWN("down"),
    CANNOT_TELL("cannot-tell"),
}

data class AvailabilityPart(
    val name: String,
    val availableReplicas: Int?,
    val specReplicas: Int?,
)

data class AvailabilityAnswer(
    val state: String,
    val parts: List<AvailabilityPart>,
    val checkedAt: String,
)

private data class Sample(
    val metricName: String,
    val deployment: String,
    val namespace: String,
    val replicas: Int?,
    val at: Instant?,
)

class CockpitAvailability(
    private val prometheusUrl: String,
    private val clock: Clock,
) {
    private val http: HttpClient = HttpClient.newBuilder().connectTimeout(TIMEOUT).build()
    private val mapper = JsonMapper.builder().build()

    fun read(): AvailabilityAnswer {
        val now = clock.instant()
        val available = fetch(AVAILABLE_METRIC)
        val spec = fetch(SPEC_METRIC)
        val samples = available.join() + spec.join()
        val mixed = samples.map { it.namespace }.distinct().size > 1
        val parts = PARTS.map { name ->
            if (mixed) {
                AvailabilityPart(name, null, null)
            } else {
                AvailabilityPart(
                    name,
                    freshValue(samples, AVAILABLE_METRIC, name, now),
                    freshValue(samples, SPEC_METRIC, name, now),
                )
            }
        }
        val state = if (mixed) AvailabilityState.CANNOT_TELL else stateOf(parts)
        return AvailabilityAnswer(state.wire, parts, now.toString())
    }

    private fun stateOf(parts: List<AvailabilityPart>): AvailabilityState =
        when {
            parts.any { it.availableReplicas == 0 } -> {
                AvailabilityState.DOWN
            }

            parts.all { (it.availableReplicas ?: 0) > 0 && it.specReplicas != null } -> {
                AvailabilityState.UP
            }

            else -> {
                AvailabilityState.CANNOT_TELL
            }
        }

    private fun freshValue(
        samples: List<Sample>,
        metric: String,
        deployment: String,
        now: Instant,
    ): Int? =
        samples
            .filter { it.metricName == metric && it.deployment == deployment }
            .firstOrNull { sample ->
                sample.at?.let { Duration.between(it, now) <= STALE_AFTER } == true
            }
            ?.replicas

    // Each call gets no answer after the timeout, and an empty list stands for no answer.
    private fun fetch(metric: String): CompletableFuture<List<Sample>> = runCatching {
        val query = """$metric{namespace=~"$NAMESPACE_MATCH",deployment=~"$DEPLOYMENT_MATCH"}"""
        val target =
            prometheusUrl.trimEnd('/') +
                "/api/v1/query?query=" +
                URLEncoder.encode(query, StandardCharsets.UTF_8)
        val request = HttpRequest.newBuilder(URI.create(target)).timeout(TIMEOUT).GET().build()
        http.sendAsync(request, HttpResponse.BodyHandlers.ofString()).thenApply { response ->
            if (response.statusCode() == HTTP_OK) samples(response.body(), metric) else emptyList()
        }
    }
        .getOrElse { CompletableFuture.completedFuture(emptyList<Sample>()) }
        .exceptionally { emptyList<Sample>() }
        .completeOnTimeout(emptyList<Sample>(), TIMEOUT.toMillis(), TimeUnit.MILLISECONDS)

    private fun samples(
        body: String,
        metric: String,
    ): List<Sample> {
        val root = runCatching { mapper.readTree(body) }.getOrNull()
        val result =
            root?.takeIf { it.path("status").asString() == "success" }?.path("data")?.path("result")
        return buildList { result?.forEach { add(it.toSample(metric)) } }
    }

    private fun JsonNode.toSample(metric: String): Sample {
        val labels = path("metric")
        val value = path("value")
        return Sample(
            metricName = metric,
            deployment = labels.path("deployment").asString(),
            namespace = labels.path("namespace").asString(),
            replicas = value.get(1)?.asString()?.let(::wholeReplicas),
            at =
                value
                    .get(0)
                    ?.takeIf { it.isNumber }
                    ?.doubleValue()
                    ?.let { Instant.ofEpochMilli((it * MILLIS_PER_SECOND).toLong()) },
        )
    }

    private fun wholeReplicas(text: String): Int? =
        text.toDoubleOrNull()?.takeIf { it >= 0 && it % 1.0 == 0.0 }?.toInt()
}

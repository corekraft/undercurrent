package dev.kore.bff.cockpit

import dev.kore.bff.flags.FlagStates
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import org.slf4j.LoggerFactory
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

internal const val ACTIVATION_SOURCE_FLAG = "undercurrent.cockpit-activation-source"
internal const val FLAG_SERVICE_BASE_URL_VARIABLE = "FLAG_SERVICE_BASE_URL"
internal const val FLAG_SERVICE_APP_KEY_VARIABLE = "FLAG_SERVICE_APP_KEY"

// The stage that the flag service reports for a flag that is off. Its README says so.
internal const val OFF_STAGE = 0

private const val APP = "undercurrent"
private const val HISTORY_SUFFIX = "/history"
private const val HTTP_OK = 200
private const val PROOF_TEXTS = 3
private val TIMEOUT: Duration = Duration.ofSeconds(2)
private val LOGGER = LoggerFactory.getLogger(ServiceActivationSource::class.java)
private val MAPPER = JsonMapper.builder().build()

data class FlagStage(
    val flag: String,
    val stage: Int,
)

// The proof that the flag service recorded when a flag moved to a stage. The history call lists it.
data class StageProof(
    val stage: Int,
    val source: String,
    val reference: String,
    val digest: String,
)

// Lists the stage of each flag from the read call of the flag service, GET
// /api/v1/apps/{app}/flags/{flag}. The call is the one that
// apps/flag-service/openapi/read-api.openapi.json in corekraft/kore lists. The listing is the
// pull request "feat(flag-service): list the read calls as a public contract",
// https://github.com/corekraft/kore/pull/6287.
//
// The source makes no call unless the activation source flag is on and both variables are set.
// A flag is listed at OFF_STAGE when the flag is off, a variable is unset or blank, the read is
// refused or fails, or its answer holds no whole-number stage. Each of these logs one line, and
// no line holds the app key.
//
// The proofs come from the history call of the same service, GET
// /api/v1/apps/{app}/flags/{flag}/history, which the same openapi file lists. The answer holds each
// change of the flag, oldest first. A flag holds no proof when the source makes no call, the call
// is refused or fails, or the answer is not a list of changes. Each of these logs one line, and no
// line holds the app key. A change without a whole-number to_stage or without a full proof is left
// out.
class ServiceActivationSource(
    private val states: FlagStates,
    private val env: (String) -> String? = { System.getenv(it) },
    private val http: HttpClient = HttpClient.newHttpClient(),
    private val log: (String) -> Unit = { LOGGER.warn(it) },
) {
    fun stages(flags: List<String>): List<FlagStage> {
        val connection = connection() ?: return flags.map { off(it) }
        return flags.map { FlagStage(it, stageOf(connection, it) ?: OFF_STAGE) }
    }

    fun proofs(flags: List<String>): Map<String, List<StageProof>> {
        val connection = connection() ?: return flags.associateWith { emptyList() }
        return flags.associateWith { proofsOf(connection, it) }
    }

    private class Connection(
        val baseUrl: String,
        val apiKey: String,
    )

    private fun off(flag: String): FlagStage = FlagStage(flag, OFF_STAGE)

    private fun setting(name: String): String? = env(name)?.takeIf { it.isNotBlank() }

    // The connection to the flag service, or null when the activation source makes no call.
    private fun connection(): Connection? {
        val baseUrl = setting(FLAG_SERVICE_BASE_URL_VARIABLE)
        val apiKey = setting(FLAG_SERVICE_APP_KEY_VARIABLE)
        return when {
            ACTIVATION_SOURCE_FLAG !in states.onNames() -> {
                null
            }

            baseUrl == null || apiKey == null -> {
                log(missingMessage(baseUrl, apiKey))
                null
            }

            else -> {
                Connection(baseUrl, apiKey)
            }
        }
    }

    private fun stageOf(
        connection: Connection,
        flag: String,
    ): Int? = requestFor(connection, flag)?.let { send(it, flag) }?.let { stageIn(it, flag) }

    private fun proofsOf(
        connection: Connection,
        flag: String,
    ): List<StageProof> {
        val history = requestFor(connection, flag, HISTORY_SUFFIX)?.let { send(it, flag) }
        return history?.let { historyIn(it, flag) }.orEmpty()
    }

    private fun requestFor(
        connection: Connection,
        flag: String,
        suffix: String = "",
    ): HttpRequest? = runCatching {
        HttpRequest.newBuilder(
                URI.create(connection.baseUrl.trimEnd('/') + "/api/v1/apps/$APP/flags/$flag$suffix")
            )
            .header("Authorization", "Bearer ${connection.apiKey}")
            .timeout(TIMEOUT)
            .GET()
            .build()
    }
        .onFailure {
            log(
                "$FLAG_SERVICE_BASE_URL_VARIABLE is not a valid http address, so the " +
                    "activation source gives $flag no stage or proof."
            )
        }
        .getOrNull()

    private fun send(
        request: HttpRequest,
        flag: String,
    ): HttpResponse<String>? =
        try {
            http.send(request, HttpResponse.BodyHandlers.ofString())
        } catch (failed: IOException) {
            log(
                "The flag service could not be reached for $flag (${failed.javaClass.simpleName}), " +
                    "so the activation source gives it no stage or proof."
            )
            null
        } catch (interrupted: InterruptedException) {
            Thread.currentThread().interrupt()
            log(
                "The read of $flag was interrupted, so the activation source gives it no stage or proof."
            )
            null
        }

    private fun stageIn(
        response: HttpResponse<String>,
        flag: String,
    ): Int? {
        val stage = if (response.statusCode() == HTTP_OK) wholeStage(response.body()) else null
        if (stage == null) {
            log(
                "The read of $flag gave no stage (status ${response.statusCode()}), so the " +
                    "activation source lists it as off. Check that $flag exists for $APP and " +
                    "that $FLAG_SERVICE_APP_KEY_VARIABLE holds a current key."
            )
        }
        return stage
    }

    private fun historyIn(
        response: HttpResponse<String>,
        flag: String,
    ): List<StageProof> {
        val proofs = if (response.statusCode() == HTTP_OK) proofsIn(response.body()) else null
        if (proofs == null) {
            log(
                "The history of $flag gave no list of changes (status ${response.statusCode()}), so " +
                    "the activation source gives it no proof. Check that $flag exists for $APP and " +
                    "that $FLAG_SERVICE_APP_KEY_VARIABLE holds a current key."
            )
        }
        return proofs.orEmpty()
    }
}

private fun missingMessage(
    baseUrl: String?,
    apiKey: String?,
): String {
    val names =
        listOfNotNull(
            FLAG_SERVICE_BASE_URL_VARIABLE.takeIf { baseUrl == null },
            FLAG_SERVICE_APP_KEY_VARIABLE.takeIf { apiKey == null },
        )
    return "Unset or blank: ${names.joinToString(", ")}. The activation source makes no call " +
        "until each one is set, so it gives no flag a stage or a proof."
}

private fun wholeStage(body: String): Int? = runCatching {
    MAPPER.readTree(body).get("stage")?.takeIf { it.isInt }?.intValue()
}
    .getOrNull()

private fun proofsIn(body: String): List<StageProof>? {
    val changes = runCatching { MAPPER.readTree(body) }.getOrNull()
    return if (changes != null && changes.isArray) changes.mapNotNull { proofOf(it) } else null
}

private fun proofOf(change: JsonNode): StageProof? {
    val stage = change.get("to_stage")?.takeIf { it.isInt }?.intValue()
    val proof = change.get("proof")?.takeIf { it.isObject }
    val texts =
        listOfNotNull(proof?.textOf("source"), proof?.textOf("reference"), proof?.textOf("digest"))
    return if (stage != null && texts.size == PROOF_TEXTS) {
        StageProof(stage, texts[0], texts[1], texts[2])
    } else {
        null
    }
}

private fun JsonNode.textOf(name: String): String? =
    get(name)?.takeIf { it.isString }?.stringValue()

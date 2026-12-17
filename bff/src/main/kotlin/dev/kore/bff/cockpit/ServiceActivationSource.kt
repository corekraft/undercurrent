package dev.kore.bff.cockpit

import dev.kore.bff.flags.FlagStates
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import org.slf4j.LoggerFactory
import tools.jackson.databind.json.JsonMapper

internal const val ACTIVATION_SOURCE_FLAG = "undercurrent.cockpit-activation-source"
internal const val FLAG_SERVICE_BASE_URL_VARIABLE = "FLAG_SERVICE_BASE_URL"
internal const val FLAG_SERVICE_APP_KEY_VARIABLE = "FLAG_SERVICE_APP_KEY"

// The stage that the flag service reports for a flag that is off. Its README says so.
internal const val OFF_STAGE = 0

private const val APP = "undercurrent"
private const val HTTP_OK = 200
private val TIMEOUT: Duration = Duration.ofSeconds(2)
private val LOGGER = LoggerFactory.getLogger(ServiceActivationSource::class.java)

data class FlagStage(
    val flag: String,
    val stage: Int,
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
class ServiceActivationSource(
    private val states: FlagStates,
    private val env: (String) -> String? = { System.getenv(it) },
    private val http: HttpClient = HttpClient.newHttpClient(),
    private val log: (String) -> Unit = { LOGGER.warn(it) },
) {
    private val mapper = JsonMapper.builder().build()

    fun stages(flags: List<String>): List<FlagStage> {
        val baseUrl = setting(FLAG_SERVICE_BASE_URL_VARIABLE)
        val apiKey = setting(FLAG_SERVICE_APP_KEY_VARIABLE)
        return when {
            ACTIVATION_SOURCE_FLAG !in states.onNames() -> {
                flags.map { off(it) }
            }

            baseUrl == null || apiKey == null -> {
                log(missingMessage(baseUrl, apiKey))
                flags.map { off(it) }
            }

            else -> {
                flags.map { FlagStage(it, stageOf(baseUrl, apiKey, it) ?: OFF_STAGE) }
            }
        }
    }

    private fun off(flag: String): FlagStage = FlagStage(flag, OFF_STAGE)

    private fun setting(name: String): String? = env(name)?.takeIf { it.isNotBlank() }

    private fun missingMessage(
        baseUrl: String?,
        apiKey: String?,
    ): String {
        val names =
            listOfNotNull(
                FLAG_SERVICE_BASE_URL_VARIABLE.takeIf { baseUrl == null },
                FLAG_SERVICE_APP_KEY_VARIABLE.takeIf { apiKey == null },
            )
        return "Unset or blank: ${names.joinToString(", ")}. The activation source lists every flag " +
            "as off and makes no call until each one is set."
    }

    private fun stageOf(
        baseUrl: String,
        apiKey: String,
        flag: String,
    ): Int? = requestFor(baseUrl, apiKey, flag)?.let { send(it, flag) }?.let { stageIn(it, flag) }

    private fun requestFor(
        baseUrl: String,
        apiKey: String,
        flag: String,
    ): HttpRequest? = runCatching {
        HttpRequest.newBuilder(URI.create(baseUrl.trimEnd('/') + "/api/v1/apps/$APP/flags/$flag"))
            .header("Authorization", "Bearer $apiKey")
            .timeout(TIMEOUT)
            .GET()
            .build()
    }
        .onFailure {
            log(
                "$FLAG_SERVICE_BASE_URL_VARIABLE is not a valid http address, so the " +
                    "activation source lists $flag as off."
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
                    "so the activation source lists it as off."
            )
            null
        } catch (interrupted: InterruptedException) {
            Thread.currentThread().interrupt()
            log("The read of $flag was interrupted, so the activation source lists it as off.")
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

    private fun wholeStage(body: String): Int? = runCatching {
        mapper.readTree(body).get("stage")?.takeIf { it.isInt }?.intValue()
    }
        .getOrNull()
}

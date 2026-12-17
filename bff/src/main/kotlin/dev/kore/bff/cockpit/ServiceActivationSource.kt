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

private const val APP = "undercurrent"
private const val HTTP_OK = 200
private val TIMEOUT: Duration = Duration.ofSeconds(2)
private val LOGGER = LoggerFactory.getLogger(ServiceActivationSource::class.java)

data class FlagStage(
    val flag: String,
    val stage: Int,
)

// Lists the stage of each flag from the read call of the flag service. It makes no call unless the
// activation source flag is on and both environment variables are set. Any missing setting, refused
// read or transport error lists nothing and logs one line. That line never holds the app key.
class ServiceActivationSource(
    private val states: FlagStates,
    private val env: (String) -> String? = { System.getenv(it) },
    private val http: HttpClient = HttpClient.newHttpClient(),
    private val log: (String) -> Unit = { LOGGER.warn(it) },
) {
    private val mapper = JsonMapper.builder().build()

    fun stages(flags: List<String>): List<FlagStage> {
        if (ACTIVATION_SOURCE_FLAG !in states.onNames()) return emptyList()
        return when (val outcome = readAll(flags)) {
            is Outcome.Read -> {
                outcome.stages
            }

            is Outcome.Refused -> {
                log(outcome.reason)
                emptyList()
            }
        }
    }

    private fun readAll(flags: List<String>): Outcome {
        val baseUrl = setting(FLAG_SERVICE_BASE_URL_VARIABLE)
        val apiKey = setting(FLAG_SERVICE_APP_KEY_VARIABLE)
        return if (baseUrl == null || apiKey == null) {
            Outcome.Refused(missingMessage(baseUrl, apiKey))
        } else {
            readEach(baseUrl, apiKey, flags)
        }
    }

    private fun readEach(
        baseUrl: String,
        apiKey: String,
        flags: List<String>,
    ): Outcome =
        try {
            Outcome.Read(flags.map { stageOf(baseUrl, apiKey, it) })
        } catch (refused: ReadRefused) {
            Outcome.Refused(refused.reason)
        }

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
        return "Unset or blank: ${names.joinToString(", ")}. The activation source lists no " +
            "stages and makes no call until each one is set."
    }

    private fun stageOf(
        baseUrl: String,
        apiKey: String,
        flag: String,
    ): FlagStage {
        // Capability request: https://github.com/corekraft/kore/issues/6222.
        // The flag service read API is not yet a listed public contract.
        // The flag stays off until that issue closes.
        val response = send(requestFor(baseUrl, apiKey, flag), flag)
        if (response.statusCode() != HTTP_OK) {
            throw ReadRefused(
                "The flag service refused the read of $flag with status ${response.statusCode()}, " +
                    "so the activation source lists no stages. Check that the flag exists for $APP " +
                    "and that $FLAG_SERVICE_APP_KEY_VARIABLE holds a current key."
            )
        }
        val stage = mapper.readTree(response.body()).get("stage")
        if (stage == null || !stage.isInt) {
            throw ReadRefused(
                "The read of $flag has no integer stage, so the activation source lists no stages. " +
                    "Compare the answer with read-staged-flag.json in the flag service contract."
            )
        }
        return FlagStage(flag, stage.intValue())
    }

    private fun requestFor(
        baseUrl: String,
        apiKey: String,
        flag: String,
    ): HttpRequest =
        try {
            HttpRequest.newBuilder(
                    URI.create(baseUrl.trimEnd('/') + "/api/v1/apps/$APP/flags/$flag")
                )
                .header("Authorization", "Bearer $apiKey")
                .timeout(TIMEOUT)
                .GET()
                .build()
        } catch (invalid: IllegalArgumentException) {
            throw ReadRefused(
                "$FLAG_SERVICE_BASE_URL_VARIABLE is not a valid http address, so the activation " +
                    "source lists no stages for $flag.",
                invalid,
            )
        }

    private fun send(
        request: HttpRequest,
        flag: String,
    ): HttpResponse<String> =
        try {
            http.send(request, HttpResponse.BodyHandlers.ofString())
        } catch (failed: IOException) {
            throw ReadRefused(
                "The flag service could not be reached for the read of $flag " +
                    "(${failed.javaClass.simpleName}), so the activation source lists no stages.",
                failed,
            )
        } catch (interrupted: InterruptedException) {
            Thread.currentThread().interrupt()
            throw ReadRefused(
                "The read of $flag was interrupted, so the activation source lists no stages.",
                interrupted,
            )
        }

    private sealed interface Outcome {
        data class Read(val stages: List<FlagStage>) : Outcome

        data class Refused(val reason: String) : Outcome
    }

    private class ReadRefused(
        val reason: String,
        cause: Throwable? = null,
    ) : RuntimeException(reason, cause)
}

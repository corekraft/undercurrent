package dev.kore.bff.cockpit

import dev.kore.bff.flags.FlagStates
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import tools.jackson.databind.json.JsonMapper

internal const val ACTIVATION_SOURCE_FLAG = "undercurrent.cockpit-activation-source"
private const val HTTP_OK = 200
private val TIMEOUT: Duration = Duration.ofSeconds(2)

data class FlagStage(
    val flag: String,
    val stage: Int,
)

// Lists the stage of each flag from the read call of the flag service. With the activation source
// flag off it makes no call and lists nothing. The address and the app key are passed in; the
// source holds no default for either.
class ServiceActivationSource(
    private val states: FlagStates,
    private val baseUrl: URI,
    private val app: String,
    private val apiKey: String,
    private val http: HttpClient = HttpClient.newHttpClient(),
) {
    private val mapper = JsonMapper.builder().build()

    fun stages(flags: List<String>): List<FlagStage> {
        if (ACTIVATION_SOURCE_FLAG !in states.onNames()) return emptyList()
        return flags.map { stageOf(it) }
    }

    private fun stageOf(flag: String): FlagStage {
        val target = baseUrl.toString().trimEnd('/') + "/api/v1/apps/$app/flags/$flag"
        val request =
            HttpRequest.newBuilder(URI.create(target))
                .header("Authorization", "Bearer $apiKey")
                .timeout(TIMEOUT)
                .GET()
                .build()
        val response = http.send(request, HttpResponse.BodyHandlers.ofString())
        if (response.statusCode() != HTTP_OK) {
            error(
                "The flag service refused the read of $flag with status ${response.statusCode()}. " +
                    "Check that the flag exists for $app and that the app key is current."
            )
        }
        val stage = mapper.readTree(response.body()).get("stage")
        if (stage == null || !stage.isInt) {
            error(
                "The read of $flag has no integer stage. Compare the answer with " +
                    "read-staged-flag.json in the flag service contract."
            )
        }
        return FlagStage(flag, stage.intValue())
    }
}

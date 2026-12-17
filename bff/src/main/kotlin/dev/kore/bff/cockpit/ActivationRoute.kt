package dev.kore.bff.cockpit

import dev.kore.bff.flags.FlagManifest
import dev.kore.bff.flags.FlagStates
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

internal const val ACTIVATION_PATH = "/api/cockpit/activation"

// The manifest names a flag with its app as a prefix. The flag service names the flag without it,
// as its recorded answers of the read and history calls do.
private const val APP_PREFIX = "undercurrent."

data class ActivationAnswer(
    val flag: String,
    val stage: Int,
    val proofs: List<StageProof>,
)

@Configuration(proxyBeanMethods = false)
class ActivationConfiguration {
    @Bean
    fun serviceActivationSource(states: FlagStates): ServiceActivationSource =
        ServiceActivationSource(states)
}

// Serves the stage and the proofs of each flag of the manifest, read by the activation source. The
// answer lists the flags in the order of the manifest. While the activation source flag is off the
// answer is an empty list, and the source makes no call to the flag service.
@RestController
class ActivationRoute(
    private val source: ServiceActivationSource,
    private val states: FlagStates,
    private val manifest: FlagManifest,
) {
    @GetMapping(ACTIVATION_PATH)
    fun read(): List<ActivationAnswer> =
        if (ACTIVATION_SOURCE_FLAG in states.onNames()) {
            answerOf(manifest.names.map { it.removePrefix(APP_PREFIX) })
        } else {
            emptyList()
        }

    private fun answerOf(flags: List<String>): List<ActivationAnswer> {
        val proofs = source.proofs(flags)
        return source.stages(flags).map {
            ActivationAnswer(it.flag, it.stage, proofs[it.flag].orEmpty())
        }
    }
}

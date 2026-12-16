package dev.kore.bff.flags

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

@RestController
class FlagController(
    private val manifest: FlagManifest,
    private val states: FlagStates,
) {
    @GetMapping("/api/flags")
    fun read(): Map<String, Boolean> {
        val on = states.onNames()
        return manifest.names.associateWith { it in on }
    }
}

package dev.kore.bff.flags

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

data class FlagView(
    val name: String,
    val on: Boolean,
)

data class FlagsView(val flags: List<FlagView>)

@RestController
class FlagController(
    private val manifest: FlagManifest,
    private val states: FlagStates,
) {
    @GetMapping("/api/flags")
    fun read(): FlagsView {
        val on = states.onNames()
        return FlagsView(manifest.names.map { FlagView(name = it, on = it in on) })
    }
}

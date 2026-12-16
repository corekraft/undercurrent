package dev.kore.bff.flags

import java.nio.file.Files
import java.nio.file.Path
import java.time.Duration
import java.time.Instant
import tools.jackson.databind.json.JsonMapper

class FlagStates(
    private val now: () -> Instant = { Instant.now() },
    private val readStateFile: () -> String?,
) {
    private var onNames: Set<String> = emptySet()
    private var readAt: Instant? = null

    @Synchronized
    fun onNames(): Set<String> {
        val current = now()
        val last = readAt
        if (last == null || Duration.between(last, current) >= REREAD_EVERY) {
            onNames = parse(readStateFile())
            readAt = current
        }
        return onNames
    }

    companion object {
        const val STATE_FILE = "/etc/kore/flags/flags.json"
        val REREAD_EVERY: Duration = Duration.ofSeconds(30)
        private val MAPPER = JsonMapper.builder().build()

        fun fromFile(path: Path): FlagStates = FlagStates {
            if (Files.exists(path)) Files.readString(path) else null
        }

        // The file is the flat object kore writes, {"<name>": true | false}. A missing file,
        // malformed text, a non-object and a value that is not a boolean all read as off.
        private fun parse(text: String?): Set<String> {
            val root = text?.let { runCatching { MAPPER.readTree(it) }.getOrNull() }
            return if (root == null || !root.isObject) {
                emptySet()
            } else {
                root
                    .properties()
                    .filter { (_, state) -> state.isBoolean && state.booleanValue() }
                    .map { it.key }
                    .toSet()
            }
        }
    }
}

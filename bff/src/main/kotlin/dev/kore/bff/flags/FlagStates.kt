package dev.kore.bff.flags

import java.nio.file.Files
import java.nio.file.Path
import tools.jackson.databind.json.JsonMapper

// The flag state that the platform publishes as flags.json beside the BFF. A flag the file
// leaves out reads off. The file is read on each request, so a new state shows without a
// restart, and no state is held in memory across replicas.
class FlagStates(private val readStateFile: () -> String?) {
    fun onNames(): Set<String> {
        val text = readStateFile() ?: return emptySet()
        return parse(text)
    }

    companion object {
        const val STATE_FILE = "/etc/kore/flags/flags.json"

        private const val SHAPE = """{"flags": {"<name>": true | false}}"""

        fun fromFile(path: Path): FlagStates = FlagStates {
            if (Files.exists(path)) Files.readString(path) else null
        }

        private fun parse(text: String): Set<String> {
            val flags = JsonMapper.builder().build().readTree(text).get("flags")
            if (flags == null || !flags.isObject) {
                error("flags.json must hold $SHAPE, the shape kore writes, but this one does not")
            }
            return flags
                .properties()
                .filter { (name, state) ->
                    if (!state.isBoolean) {
                        error("flags.json must hold $SHAPE, but flag $name is not true or false")
                    }
                    state.asBoolean()
                }
                .map { it.key }
                .toSet()
        }
    }
}

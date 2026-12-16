package dev.kore.bff.flags

import tools.jackson.databind.json.JsonMapper

class FlagManifest(val names: List<String>) {
    companion object {
        fun parse(text: String): FlagManifest {
            val flags = JsonMapper.builder().build().readTree(text).get("flags")
            if (flags == null || !flags.isArray) {
                error(
                    "flags.yaml must hold a \"flags\" list; write it in JSON syntax, as the kore manifest does"
                )
            }
            val names = mutableListOf<String>()
            for (entry in flags) {
                val name = entry.get("name")
                if (name == null || !name.isString) {
                    error("every flag in flags.yaml needs a \"name\" that is a string")
                }
                names += name.asString()
            }
            return FlagManifest(names)
        }
    }
}

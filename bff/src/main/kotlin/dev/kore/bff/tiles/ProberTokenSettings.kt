package dev.kore.bff.tiles

sealed interface ProberTokenSettings {
    data object Disabled : ProberTokenSettings

    data class Enabled(
        val issuerUri: String,
        val audience: String,
    ) : ProberTokenSettings

    companion object {
        const val ISSUER_VARIABLE = "PROBER_TOKEN_ISSUER_URI"
        const val AUDIENCE_VARIABLE = "PROBER_TOKEN_AUDIENCE"

        fun from(lookup: (String) -> String?): ProberTokenSettings {
            val issuer = lookup(ISSUER_VARIABLE)?.takeIf { it.isNotBlank() }
            val audience = lookup(AUDIENCE_VARIABLE)?.takeIf { it.isNotBlank() }
            require((issuer == null) == (audience == null)) {
                "$ISSUER_VARIABLE and $AUDIENCE_VARIABLE must both be set, or both unset; " +
                    "with both unset the BFF accepts no prober token"
            }
            return if (issuer == null || audience == null) Disabled else Enabled(issuer, audience)
        }
    }
}

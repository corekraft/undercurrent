package dev.kore.bff.signin

sealed interface SigninSettings {
    data object Disabled : SigninSettings

    class Enabled(
        val issuerUri: String,
        val clientId: String,
        private val secret: String,
    ) : SigninSettings {
        fun clientSecret(): String = secret

        override fun toString(): String =
            "Enabled(issuerUri=$issuerUri, clientId=$clientId, clientSecret=***)"
    }

    companion object {
        const val FLAG_VARIABLE = "GOLDEN_PATH_SIGNIN"

        fun from(lookup: (String) -> String?): SigninSettings {
            val flag = lookup(FLAG_VARIABLE)?.takeIf { it.isNotBlank() } ?: return Disabled
            return when (flag) {
                "false" -> {
                    Disabled
                }

                "true" -> {
                    Enabled(
                        issuerUri = required(lookup, "OIDC_ISSUER_URI"),
                        clientId = required(lookup, "OIDC_CLIENT_ID"),
                        secret = required(lookup, "OIDC_CLIENT_SECRET"),
                    )
                }

                else -> {
                    throw IllegalArgumentException(
                        "$FLAG_VARIABLE must be true or false, not \"$flag\"; " +
                            "the Service's chart sets it from the golden-path-signin flag"
                    )
                }
            }
        }

        private fun required(
            lookup: (String) -> String?,
            name: String,
        ): String =
            lookup(name)?.takeIf { it.isNotBlank() }
                ?: error(
                    "$name is not set; golden-path-signin needs OIDC_ISSUER_URI, OIDC_CLIENT_ID and " +
                        "OIDC_CLIENT_SECRET at run time"
                )
    }
}

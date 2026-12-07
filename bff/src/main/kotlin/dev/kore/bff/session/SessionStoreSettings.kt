package dev.kore.bff.session

class SessionStoreSettings(
    val url: String,
    val username: String,
    private val password: String,
) {
    fun password(): String = password

    override fun toString(): String =
        "SessionStoreSettings(url=$url, username=$username, password=***)"

    companion object {
        const val FLAG_VARIABLE = "GOLDEN_PATH_BFF_SHARED_SESSION"

        fun sharedSessionEnabled(lookup: (String) -> String?): Boolean =
            when (val flag = lookup(FLAG_VARIABLE)?.takeIf { it.isNotBlank() }) {
                null,
                "false" -> {
                    false
                }

                "true" -> {
                    true
                }

                else -> {
                    throw IllegalArgumentException(
                        "$FLAG_VARIABLE must be true or false, not \"$flag\"; " +
                            "the Service's chart sets it from the golden-path-bff-shared-session flag"
                    )
                }
            }

        fun from(lookup: (String) -> String?): SessionStoreSettings =
            SessionStoreSettings(
                url = required(lookup, "spring.datasource.url", "SPRING_DATASOURCE_URL"),
                username =
                    required(lookup, "spring.datasource.username", "SPRING_DATASOURCE_USERNAME"),
                password =
                    required(lookup, "spring.datasource.password", "SPRING_DATASOURCE_PASSWORD"),
            )

        private fun required(
            lookup: (String) -> String?,
            property: String,
            variable: String,
        ): String =
            lookup(property)?.takeIf { it.isNotBlank() }
                ?: error(
                    "$variable is not set; golden-path-bff-shared-session keeps the sessions in the database " +
                        "the Service's chart claims, which sets SPRING_DATASOURCE_URL, " +
                        "SPRING_DATASOURCE_USERNAME and SPRING_DATASOURCE_PASSWORD"
                )
    }
}

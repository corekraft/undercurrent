package dev.kore.bff.migration

internal const val POSTGRES_JDBC_SCHEME = "jdbc:postgresql"

class MigrationSettings(
    val url: String,
    val username: String,
    private val password: String,
) {
    fun password(): String = password

    override fun toString(): String =
        "MigrationSettings(url=$url, username=$username, password=***)"

    companion object {
        fun from(lookup: (String) -> String?): MigrationSettings {
            val host = required(lookup, "PGHOST")
            val port = required(lookup, "PGPORT")
            val database = required(lookup, "PGDATABASE")
            val user = required(lookup, "PGUSER")
            val password = required(lookup, "PGPASSWORD")
            val sslMode = required(lookup, "PGSSLMODE")
            return MigrationSettings(
                url = jdbcUrl(host, port, database, sslMode),
                username = user,
                password = password,
            )
        }

        private fun jdbcUrl(
            host: String,
            port: String,
            database: String,
            sslMode: String,
        ): String = "$POSTGRES_JDBC_SCHEME://$host:$port/$database?sslmode=$sslMode"

        private fun required(
            lookup: (String) -> String?,
            variable: String,
        ): String =
            lookup(variable)?.takeIf { it.isNotBlank() }
                ?: error(
                    "$variable is not set; the migrate command needs PGHOST, PGPORT, PGDATABASE, " +
                        "PGUSER, PGPASSWORD and PGSSLMODE, which the platform Job sets"
                )
    }
}

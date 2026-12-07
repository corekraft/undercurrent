package dev.kore.bff.session

import javax.sql.DataSource
import org.jdbi.v3.core.Jdbi
import org.jdbi.v3.core.JdbiException
import org.springframework.beans.factory.InitializingBean

class SessionTables(dataSource: DataSource) : InitializingBean {
    private val jdbi: Jdbi = Jdbi.create(dataSource)

    override fun afterPropertiesSet() {
        jdbi.useHandle<RuntimeException> { handle ->
            for (table in TABLES) {
                try {
                    handle.createQuery("SELECT * FROM $table WHERE 1=0").mapToMap().list()
                } catch (failure: JdbiException) {
                    val cause = failure.cause ?: failure
                    throw IllegalStateException(
                        "the session table $table is missing or unreadable in the session database: " +
                            "${cause.message}; run the migrate command against it before the app starts",
                        cause,
                    )
                }
            }
        }
    }

    companion object {
        val TABLES: List<String> = listOf("SPRING_SESSION", "SPRING_SESSION_ATTRIBUTES")
    }
}

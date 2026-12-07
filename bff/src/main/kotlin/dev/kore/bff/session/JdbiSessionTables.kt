package dev.kore.bff.session

import org.jdbi.v3.core.Jdbi
import org.jdbi.v3.core.JdbiException
import org.springframework.beans.factory.InitializingBean

class JdbiSessionTables(private val jdbi: Jdbi) : InitializingBean {
    override fun afterPropertiesSet() {
        jdbi.useHandle<RuntimeException> { handle ->
            for (table in SessionTables.TABLES) {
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
}

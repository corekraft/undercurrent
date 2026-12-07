package dev.kore.bff.session

import java.sql.SQLException
import javax.sql.DataSource
import org.springframework.beans.factory.InitializingBean

class SessionTables(private val dataSource: DataSource) : InitializingBean {
    override fun afterPropertiesSet() {
        dataSource.connection.use { connection ->
            connection.createStatement().use { statement ->
                for (table in TABLES) {
                    try {
                        statement.executeQuery("SELECT * FROM $table WHERE 1=0").close()
                    } catch (failure: SQLException) {
                        throw IllegalStateException(
                            "the session table $table is missing or unreadable in the session database: " +
                                "${failure.message}; run the migrate command against it before the app starts",
                            failure,
                        )
                    }
                }
            }
        }
    }

    companion object {
        val TABLES: List<String> = listOf("SPRING_SESSION", "SPRING_SESSION_ATTRIBUTES")
    }
}

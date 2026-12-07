package dev.kore.bff.events

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import dev.kore.bff.session.SessionStoreSettings
import java.sql.SQLException
import org.springframework.beans.factory.InitializingBean

class EventStore(
    settings: SessionStoreSettings,
    hikariSettings: HikariConfig,
) : InitializingBean, AutoCloseable {
    private val pool: HikariDataSource =
        HikariDataSource().apply {
            hikariSettings.copyStateTo(this)
            poolName = "event-store"
            jdbcUrl = settings.url
            username = settings.username
            password = settings.password()
        }

    val repository: EventRepository = EventRepository(pool)

    override fun afterPropertiesSet() {
        pool.connection.use { connection ->
            connection.createStatement().use { statement ->
                try {
                    statement.executeQuery("SELECT * FROM events WHERE 1=0").close()
                } catch (failure: SQLException) {
                    throw IllegalStateException(
                        "the events table is missing or unreadable in the event database: " +
                            "${failure.message}; run the migrate command against it before the app starts",
                        failure,
                    )
                }
            }
        }
    }

    override fun close() {
        pool.close()
    }
}

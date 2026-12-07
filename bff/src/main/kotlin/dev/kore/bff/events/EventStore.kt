package dev.kore.bff.events

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import dev.kore.bff.session.SessionStoreSettings
import org.jdbi.v3.core.Jdbi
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

    val repository: EventRepository = EventRepository(Jdbi.create(pool))

    override fun afterPropertiesSet() {
        repository.checkEventsTable()
    }

    override fun close() {
        pool.close()
    }
}

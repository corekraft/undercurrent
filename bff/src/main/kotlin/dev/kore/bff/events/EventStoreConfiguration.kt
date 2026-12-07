package dev.kore.bff.events

import com.zaxxer.hikari.HikariConfig
import dev.kore.bff.session.SessionStoreSettings
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Conditional
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment

@Configuration(proxyBeanMethods = false)
@Conditional(EventDatabaseCondition::class)
class EventStoreConfiguration {
    @Bean(destroyMethod = "close")
    fun eventStore(
        environment: Environment,
        hikariSettings: HikariConfig,
    ): EventStore =
        EventStore(SessionStoreSettings.from { environment.getProperty(it) }, hikariSettings)

    @Bean fun eventRepository(store: EventStore): EventRepository = store.repository
}

package dev.kore.bff.events

import com.zaxxer.hikari.HikariConfig
import dev.kore.bff.session.SessionStoreSettings
import org.springframework.beans.factory.ObjectProvider
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Conditional
import org.springframework.context.annotation.Configuration
import org.springframework.context.annotation.DependsOn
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

    @Bean
    fun eventDispatcher(repository: EventRepository): EventDispatcher = EventDispatcher(repository)

    @Bean(destroyMethod = "close")
    @DependsOn("eventStore")
    fun eventListener(
        environment: Environment,
        handlers: ObjectProvider<EventHandler>,
    ): EventListener {
        val settings = SessionStoreSettings.from { environment.getProperty(it) }
        return EventListener(settings.url, settings.username, settings.password()).apply {
            handlers.orderedStream().forEach { register(it) }
            start()
        }
    }
}

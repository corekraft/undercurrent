package dev.kore.bff.events

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment

@Configuration(proxyBeanMethods = false)
class EventSettingsConfiguration {
    @Bean
    fun eventSettings(environment: Environment): EventSettings = EventSettings.from {
        environment.getProperty(it)
    }

    @Bean
    fun heartbeatSettings(environment: Environment): HeartbeatSettings = HeartbeatSettings.from {
        environment.getProperty(it)
    }

    @Bean
    fun drainSettings(environment: Environment): DrainSettings = DrainSettings.from {
        environment.getProperty(it)
    }
}

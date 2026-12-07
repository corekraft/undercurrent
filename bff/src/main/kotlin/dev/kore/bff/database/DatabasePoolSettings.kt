package dev.kore.bff.database

import com.zaxxer.hikari.HikariConfig
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
class DatabasePoolSettings {
    @Bean
    @ConfigurationProperties("spring.datasource.hikari")
    fun hikariSettings(): HikariConfig = HikariConfig()
}

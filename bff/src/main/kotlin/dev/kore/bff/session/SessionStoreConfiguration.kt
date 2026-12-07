package dev.kore.bff.session

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import dev.kore.bff.signin.SigninEnabledCondition
import javax.sql.DataSource
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Conditional
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment

@Configuration(proxyBeanMethods = false)
@Conditional(SigninEnabledCondition::class, SharedSessionCondition::class)
class SessionStoreConfiguration {
    @Bean
    fun sessionStoreSettings(environment: Environment): SessionStoreSettings =
        SessionStoreSettings.from {
            environment.getProperty(it)
        }

    @Bean
    @ConfigurationProperties("spring.datasource.hikari")
    fun hikariSettings(): HikariConfig = HikariConfig()

    @Bean(destroyMethod = "close")
    fun dataSource(
        settings: SessionStoreSettings,
        hikariSettings: HikariConfig,
    ): DataSource =
        HikariDataSource().apply {
            hikariSettings.copyStateTo(this)
            poolName = "session-store"
            jdbcUrl = settings.url
            username = settings.username
            password = settings.password()
        }

    @Bean fun sessionSchema(dataSource: DataSource): SessionSchema = SessionSchema(dataSource)
}

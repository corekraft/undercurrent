package dev.kore.bff.platform

import org.springframework.boot.web.servlet.FilterRegistrationBean
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.Ordered
import org.springframework.core.env.Environment

@Configuration(proxyBeanMethods = false)
class PlatformConfiguration {
    @Bean
    fun platformFacts(environment: Environment): PlatformFacts = PlatformFacts.from {
        environment.getProperty(it)
    }

    @Bean
    fun platformHeaderFilter(facts: PlatformFacts): FilterRegistrationBean<PlatformHeaderFilter> =
        FilterRegistrationBean(PlatformHeaderFilter(facts)).apply {
            addUrlPatterns("/api/*")
            order = Ordered.HIGHEST_PRECEDENCE
        }
}

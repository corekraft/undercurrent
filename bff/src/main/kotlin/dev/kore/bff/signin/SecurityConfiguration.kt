package dev.kore.bff.signin

import dev.kore.bff.cockpit.INGEST_PATH
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.Ordered
import org.springframework.core.annotation.Order
import org.springframework.core.env.Environment
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.core.Authentication
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient
import org.springframework.security.oauth2.client.registration.ClientRegistration
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository
import org.springframework.security.oauth2.client.registration.ClientRegistrations
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository
import org.springframework.security.oauth2.client.web.OAuth2AuthorizedClientRepository
import org.springframework.security.web.SecurityFilterChain

@Configuration(proxyBeanMethods = false)
class SecurityConfiguration {
    @Bean
    fun signinSettings(environment: Environment): SigninSettings = SigninSettings.from {
        environment.getProperty(it)
    }

    @Bean
    fun clientRegistrationRepository(settings: SigninSettings): ClientRegistrationRepository =
        when (settings) {
            SigninSettings.Disabled -> {
                NoClientRegistrations
            }

            is SigninSettings.Enabled -> {
                InMemoryClientRegistrationRepository(
                    ClientRegistrations.fromIssuerLocation(settings.issuerUri)
                        .registrationId(REGISTRATION_ID)
                        .clientId(settings.clientId)
                        .clientSecret(settings.clientSecret())
                        .scope("openid", "profile")
                        .build()
                )
            }
        }

    @Bean fun authorizedClientRepository(): OAuth2AuthorizedClientRepository = NoAuthorizedClients

    @Bean
    fun filterChain(
        http: HttpSecurity,
        settings: SigninSettings,
    ): SecurityFilterChain =
        when (settings) {
            SigninSettings.Disabled -> {
                http
                    .authorizeHttpRequests { it.anyRequest().permitAll() }
                    .csrf { it.disable() }
                    .headers { it.disable() }
                    .build()
            }

            is SigninSettings.Enabled -> {
                http
                    .authorizeHttpRequests { authorize ->
                        RoutePolicy.publicPatterns.forEach {
                            authorize.requestMatchers(it).permitAll()
                        }
                        authorize.anyRequest().authenticated()
                    }
                    .csrf { it.ignoringRequestMatchers("/api/tiles") }
                    .oauth2Login {}
                    .build()
            }
        }

    // The publisher posts with a bearer token, not a browser session. This chain takes only the
    // ingest path, leaves it open to the controller, which checks the token first, and exempts it
    // from CSRF. Every other route still runs through the chain above.
    @Bean
    @Order(Ordered.HIGHEST_PRECEDENCE)
    fun publisherIngestFilterChain(http: HttpSecurity): SecurityFilterChain =
        http
            .securityMatcher(INGEST_PATH)
            .authorizeHttpRequests { it.anyRequest().permitAll() }
            .csrf { it.disable() }
            .build()

    companion object {
        const val REGISTRATION_ID = "golden-path"
    }

    private object NoClientRegistrations : ClientRegistrationRepository {
        override fun findByRegistrationId(registrationId: String): ClientRegistration? = null
    }

    private object NoAuthorizedClients : OAuth2AuthorizedClientRepository {
        override fun <T : OAuth2AuthorizedClient> loadAuthorizedClient(
            clientRegistrationId: String,
            principal: Authentication,
            request: HttpServletRequest,
        ): T? = null

        override fun saveAuthorizedClient(
            authorizedClient: OAuth2AuthorizedClient,
            principal: Authentication,
            request: HttpServletRequest,
            response: HttpServletResponse,
        ) = Unit

        override fun removeAuthorizedClient(
            clientRegistrationId: String,
            principal: Authentication,
            request: HttpServletRequest,
            response: HttpServletResponse,
        ) = Unit
    }
}

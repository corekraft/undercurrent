package dev.kore.bff.tiles

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtClaimNames
import org.springframework.security.oauth2.jwt.JwtClaimValidator
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.security.oauth2.jwt.JwtValidators
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder

private const val BEARER_SCHEME = "Bearer"

fun isBearer(authorization: String?): Boolean =
    authorization?.startsWith(BEARER_SCHEME, ignoreCase = true) == true

// With no prober settings there is no decoder, and every token is refused.
class ProberCredentialCheck(private val decoder: JwtDecoder?) {
    fun accepts(authorization: String?): Boolean {
        val verifier = decoder
        val token = authorization?.takeIf { isBearer(it) }?.substring(BEARER_SCHEME.length)?.trim()
        return verifier != null && token != null && runCatching { verifier.decode(token) }.isSuccess
    }
}

// Discovery runs on the first decode, so the BFF starts while the issuer is down.
// A failed first decode is not kept: the next token tries again.
internal fun proberJwtDecoder(
    issuerUri: String,
    audience: String,
): JwtDecoder =
    object : JwtDecoder {
        private val verifier by lazy {
            NimbusJwtDecoder.withIssuerLocation(issuerUri).build().apply {
                setJwtValidator(
                    DelegatingOAuth2TokenValidator<Jwt>(
                        JwtValidators.createDefaultWithIssuer(issuerUri),
                        JwtClaimValidator<List<String>>(JwtClaimNames.AUD) {
                            it.contains(audience)
                        },
                    )
                )
            }
        }

        override fun decode(token: String): Jwt = verifier.decode(token)
    }

@Configuration(proxyBeanMethods = false)
class ProberConfiguration {
    @Bean
    fun proberCredentialCheck(environment: Environment): ProberCredentialCheck =
        ProberCredentialCheck(
            when (val settings = ProberTokenSettings.from { environment.getProperty(it) }) {
                ProberTokenSettings.Disabled -> {
                    null
                }

                is ProberTokenSettings.Enabled -> {
                    proberJwtDecoder(settings.issuerUri, settings.audience)
                }
            }
        )
}

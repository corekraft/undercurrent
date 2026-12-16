package dev.kore.bff.cockpit

import dev.kore.bff.flags.FlagStates
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator
import org.springframework.security.oauth2.core.OAuth2TokenValidator
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtClaimNames
import org.springframework.security.oauth2.jwt.JwtClaimValidator
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.security.oauth2.jwt.JwtValidators
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RestController

internal const val INGEST_FLAG = "undercurrent.cockpit-ingest"
internal const val INGEST_PATH = "/api/cockpit/snapshots"
const val PUBLISHER_ISSUER = "https://token.actions.githubusercontent.com"
const val PUBLISHER_JWKS = "https://token.actions.githubusercontent.com/.well-known/jwks"
const val PUBLISHER_AUDIENCE = "undercurrent-cockpit"
const val PUBLISHER_REPOSITORY = "corekraft/kore"
const val PUBLISHER_REF = "refs/heads/main"
const val PUBLISHER_WORKFLOW_REF =
    "corekraft/kore/.github/workflows/cockpit-publish.yml@refs/heads/main"

private const val BEARER = "Bearer "
private const val REPOSITORY_CLAIM = "repository"
private const val REF_CLAIM = "ref"
private const val WORKFLOW_REF_CLAIM = "workflow_ref"

// Verifies the bearer token as a GitHub OIDC token of the publisher workflow. Any failure, a bad
// signature, a claim that differs, an unreachable key set, refuses the post. Nothing is logged.
class PublisherCredentialCheck(private val decoder: JwtDecoder) {
    fun accepts(authorization: String?): Boolean =
        authorization != null &&
            authorization.startsWith(BEARER, ignoreCase = true) &&
            runCatching { decoder.decode(authorization.substring(BEARER.length)) }.isSuccess
}

internal fun publisherValidator(): OAuth2TokenValidator<Jwt> =
    DelegatingOAuth2TokenValidator<Jwt>(
        JwtValidators.createDefaultWithIssuer(PUBLISHER_ISSUER),
        JwtClaimValidator<List<String>>(JwtClaimNames.AUD) { it.contains(PUBLISHER_AUDIENCE) },
        JwtClaimValidator<String>(REPOSITORY_CLAIM) { it == PUBLISHER_REPOSITORY },
        JwtClaimValidator<String>(REF_CLAIM) { it == PUBLISHER_REF },
        JwtClaimValidator<String>(WORKFLOW_REF_CLAIM) { it == PUBLISHER_WORKFLOW_REF },
    )

// The key set is fetched on the first decode, not here, so the BFF starts while GitHub is down.
internal fun publisherJwtDecoder(jwkSetUri: String = PUBLISHER_JWKS): JwtDecoder =
    NimbusJwtDecoder.withJwkSetUri(jwkSetUri).build().apply {
        setJwtValidator(publisherValidator())
    }

@Configuration(proxyBeanMethods = false)
class CockpitIngestConfiguration {
    @Bean
    fun publisherCredentialCheck(): PublisherCredentialCheck =
        PublisherCredentialCheck(publisherJwtDecoder())
}

@RestController
class CockpitIngestController(
    private val credential: PublisherCredentialCheck,
    private val states: FlagStates,
) {
    @PostMapping(INGEST_PATH)
    fun post(
        @RequestHeader(HttpHeaders.AUTHORIZATION, required = false) authorization: String?
    ): ResponseEntity<Unit> =
        when {
            INGEST_FLAG !in states.onNames() -> {
                ResponseEntity.notFound().build()
            }

            !credential.accepts(authorization) -> {
                ResponseEntity.status(HttpStatus.UNAUTHORIZED).build()
            }

            else -> {
                handlePost()
            }
        }

    private fun handlePost(): ResponseEntity<Unit> = ResponseEntity.accepted().build()
}

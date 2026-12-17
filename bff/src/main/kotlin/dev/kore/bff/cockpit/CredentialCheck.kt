package dev.kore.bff.cockpit

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import dev.kore.bff.events.EventDatabaseCondition
import dev.kore.bff.flags.FlagStates
import dev.kore.bff.session.SessionStoreSettings
import jakarta.servlet.http.HttpServletRequest
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Conditional
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment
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
import tools.jackson.databind.json.JsonMapper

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

    // The records live in the database that spring.datasource.url names, as the event store does.
    // Without that URL there is no bean, and a valid post with the ingest flag on answers 503.
    @Bean
    @Conditional(EventDatabaseCondition::class)
    fun ingestRoute(
        environment: Environment,
        hikariSettings: HikariConfig,
        states: FlagStates,
    ): IngestRoute {
        val settings = SessionStoreSettings.from { environment.getProperty(it) }
        val pool =
            HikariDataSource().apply {
                hikariSettings.copyStateTo(this)
                poolName = "cockpit-ingest"
                jdbcUrl = settings.url
                username = settings.username
                password = settings.password()
            }
        return IngestRoute(SnapshotRecordAppender(pool, states))
    }
}

// A body larger than this answers 413 before anything parses it.
private const val MAX_BODY_BYTES = 64 * 1024
private val MAPPER = JsonMapper.builder().build()

@RestController
class CockpitIngestController(
    private val credential: PublisherCredentialCheck,
    private val states: FlagStates,
    private val route: IngestRoute?,
) {
    @PostMapping(INGEST_PATH)
    fun post(
        @RequestHeader(HttpHeaders.AUTHORIZATION, required = false) authorization: String?,
        request: HttpServletRequest,
    ): ResponseEntity<String> =
        when {
            INGEST_FLAG !in states.onNames() -> {
                ResponseEntity.notFound().build()
            }

            !credential.accepts(authorization) -> {
                ResponseEntity.status(HttpStatus.UNAUTHORIZED).build()
            }

            else -> {
                handlePost(request)
            }
        }

    // Reads at most one byte past the limit, so an oversized body is never held in full.
    private fun handlePost(request: HttpServletRequest): ResponseEntity<String> {
        val body = request.inputStream.readNBytes(MAX_BODY_BYTES + 1)
        return when {
            body.size > MAX_BODY_BYTES -> {
                ResponseEntity.status(HttpStatus.CONTENT_TOO_LARGE).build()
            }

            else -> {
                answerFor(body)
            }
        }
    }

    // The answer carries no body, so no schema error or value is echoed to the publisher. The one
    // exception is the fixed text of a 503, which names the state and carries nothing of the post.
    private fun answerFor(body: ByteArray): ResponseEntity<String> {
        val json = runCatching { MAPPER.readTree(body) }.getOrNull()
        return when {
            json == null -> ResponseEntity.badRequest().build()
            route == null -> ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build()
            else -> answerOf(route.post(json))
        }
    }

    private fun answerOf(result: IngestResult): ResponseEntity<String> =
        ResponseEntity.status(result.httpStatus).body((result as? IngestResult.Unavailable)?.reason)
}

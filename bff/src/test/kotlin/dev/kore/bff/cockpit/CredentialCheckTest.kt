package dev.kore.bff.cockpit

import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.RSASSASigner
import com.nimbusds.jose.jwk.RSAKey
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.SignedJWT
import dev.kore.bff.flags.FlagStates
import dev.kore.bff.get
import dev.kore.bff.port
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldNotContain
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Instant
import java.util.Date
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.http.HttpHeaders
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.MvcResult
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.setup.MockMvcBuilders

private val publisherKey: RSAKey = RSAKeyGenerator(2048).keyID("publisher-test").generate()
private val otherKey: RSAKey = RSAKeyGenerator(2048).keyID("other-test").generate()
private const val INGEST_ON = """{"undercurrent.cockpit-ingest":true}"""
private const val INGEST_OFF = """{"undercurrent.cockpit-ingest":false}"""

// The claims of a token. Each test changes only the claim it names.
private data class Claims(
    val issuer: String = PUBLISHER_ISSUER,
    val audience: String = PUBLISHER_AUDIENCE,
    val repository: String = PUBLISHER_REPOSITORY,
    val ref: String = PUBLISHER_REF,
    val workflowRef: String = PUBLISHER_WORKFLOW_REF,
    val expiresAt: Instant = Instant.now().plusSeconds(300),
) {
    fun toJwt(): JWTClaimsSet =
        JWTClaimsSet.Builder()
            .issuer(issuer)
            .subject("repo:corekraft/kore:ref:refs/heads/main")
            .audience(audience)
            .issueTime(Date.from(Instant.now()))
            .expirationTime(Date.from(expiresAt))
            .claim("repository", repository)
            .claim("ref", ref)
            .claim("workflow_ref", workflowRef)
            .build()
}

private fun signed(
    key: RSAKey,
    claims: JWTClaimsSet,
): String {
    val header = JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.keyID).build()
    return SignedJWT(header, claims).apply { sign(RSASSASigner(key)) }.serialize()
}

// The production validator, checked against a key the test holds, so no request leaves the test.
private fun localCheck(): PublisherCredentialCheck =
    PublisherCredentialCheck(
        NimbusJwtDecoder.withPublicKey(publisherKey.toRSAPublicKey()).build().apply {
            setJwtValidator(publisherValidator())
        }
    )

private fun mockMvcFor(stateFile: String): MockMvc =
    MockMvcBuilders.standaloneSetup(CockpitIngestController(localCheck(), FlagStates { stateFile }))
        .build()

private fun MockMvc.postSnapshot(authorization: String?): MvcResult {
    val request =
        post("/api/cockpit/snapshots").contentType(MediaType.APPLICATION_JSON).content("{}")
    if (authorization != null) request.header(HttpHeaders.AUTHORIZATION, authorization)
    return perform(request).andReturn()
}

private fun ConfigurableApplicationContext.postWithoutCredential(): HttpResponse<String> {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}/api/cockpit/snapshots"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString("{}"))
    return HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofString())
}

class CredentialCheckTest :
    DescribeSpec({
        describe("POST /api/cockpit/snapshots with the ingest flag on") {
            it("refuses a post that carries no token with 401") {
                mockMvcFor(INGEST_ON).postSnapshot(authorization = null).response.status shouldBe
                    401
            }

            it("refuses a token that the publisher's key did not sign, with 401") {
                val forged = signed(otherKey, Claims().toJwt())

                mockMvcFor(INGEST_ON).postSnapshot("Bearer $forged").response.status shouldBe 401
            }

            val rejectedClaims: List<Pair<String, JWTClaimsSet>> =
                listOf(
                    "refuses a token from another issuer with 401" to
                        Claims(issuer = "https://example.com").toJwt(),
                    "refuses a token whose audience is not undercurrent-cockpit with 401" to
                        Claims(audience = "some-other-audience").toJwt(),
                    "refuses a token from another repository with 401" to
                        Claims(repository = "corekraft/undercurrent").toJwt(),
                    "refuses a token from a ref other than main with 401" to
                        Claims(ref = "refs/heads/feature").toJwt(),
                    "refuses a token from another workflow file with 401" to
                        Claims(
                                workflowRef =
                                    "corekraft/kore/.github/workflows/other.yml@refs/heads/main"
                            )
                            .toJwt(),
                    "refuses an expired token with 401" to
                        Claims(expiresAt = Instant.now().minusSeconds(3600)).toJwt(),
                )
            rejectedClaims.forEach { (name, claims) ->
                it(name) {
                    val token = signed(publisherKey, claims)

                    mockMvcFor(INGEST_ON).postSnapshot("Bearer $token").response.status shouldBe 401
                }
            }

            it(
                "passes a post whose publisher token matches every claim on to the handler, which answers 202"
            ) {
                val token = signed(publisherKey, Claims().toJwt())

                mockMvcFor(INGEST_ON).postSnapshot("Bearer $token").response.status shouldBe 202
            }

            it("never echoes the token or a claim in a response body or header") {
                val token =
                    signed(publisherKey, Claims(repository = "corekraft/undercurrent").toJwt())
                val refused = mockMvcFor(INGEST_ON).postSnapshot("Bearer $token")
                val accepted =
                    mockMvcFor(INGEST_ON)
                        .postSnapshot("Bearer ${signed(publisherKey, Claims().toJwt())}")

                for (result in listOf(refused, accepted)) {
                    result.response.contentAsString shouldNotContain token
                    result.response.contentAsString shouldNotContain PUBLISHER_REPOSITORY
                    result.response.headerNames.forEach { name ->
                        result.response.getHeader(name).orEmpty() shouldNotContain token
                    }
                }
            }

            it(
                "builds the publisher decoder without fetching the keys, and refuses while they are unreachable"
            ) {
                val unreachable =
                    PublisherCredentialCheck(publisherJwtDecoder("http://127.0.0.1:1/jwks"))
                val token = signed(publisherKey, Claims().toJwt())

                unreachable.accepts("Bearer $token") shouldBe false
            }
        }

        describe("POST /api/cockpit/snapshots with the ingest flag off") {
            it("answers 404 to a post even when it carries a valid publisher token") {
                val token = signed(publisherKey, Claims().toJwt())

                mockMvcFor(INGEST_OFF).postSnapshot("Bearer $token").response.status shouldBe 404
            }
        }
    })

class CockpitRouteSignInTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeSpec {
            context =
                startApp(
                    "GOLDEN_PATH_SIGNIN=true",
                    "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                    "OIDC_CLIENT_ID=golden-path",
                    "OIDC_CLIENT_SECRET=test-only-secret-value",
                )
        }
        afterSpec { context.close() }

        describe("with sign-in on") {
            it(
                "keeps every other route behind sign-in, and lets the publisher post reach its route"
            ) {
                context.get("/api/flags").statusCode() shouldBe 302
                context.postWithoutCredential().statusCode() shouldBe 404
            }
        }
    })

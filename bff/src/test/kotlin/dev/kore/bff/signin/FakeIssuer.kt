package dev.kore.bff.signin

import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.RSASSASigner
import com.nimbusds.jose.jwk.JWKSet
import com.nimbusds.jose.jwk.RSAKey
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.SignedJWT
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetAddress
import java.net.InetSocketAddress
import java.time.Instant
import java.util.Date
import java.util.concurrent.Executors

internal object FakeIssuer {
    const val SUBJECT = "probe-subject"
    const val ACCESS_TOKEN = "test-only-access-token"
    const val REFRESH_TOKEN = "test-only-refresh-token"
    const val PROBER_AUDIENCE = "undercurrent"
    private const val LIFETIME_SECONDS = 300L

    private val key: RSAKey = RSAKeyGenerator(2048).keyID("fake-issuer").generate()

    private val server: HttpServer =
        HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0).apply {
            createContext("/.well-known/openid-configuration") { respond(it, discovery()) }
            createContext("/jwks") { respond(it, JWKSet(key.toPublicJWK()).toString()) }
            createContext("/token") { respond(it, tokens(nonce = authorizationCode(it))) }
            executor = Executors.newSingleThreadExecutor { Thread(it).apply { isDaemon = true } }
            start()
        }

    val uri: String = "http://127.0.0.1:${server.address.port}"

    private fun discovery(): String =
        """{"issuer":"$uri","authorization_endpoint":"$uri/authorize","token_endpoint":"$uri/token",""" +
            """"jwks_uri":"$uri/jwks","response_types_supported":["code"],"subject_types_supported":["public"],""" +
            """"id_token_signing_alg_values_supported":["RS256"]}"""

    private fun authorizationCode(exchange: HttpExchange): String =
        exchange.requestBody
            .readBytes()
            .decodeToString()
            .split("&")
            .single { it.startsWith("code=") }
            .removePrefix("code=")

    private fun tokens(nonce: String): String =
        """{"access_token":"$ACCESS_TOKEN","refresh_token":"$REFRESH_TOKEN",""" +
            """"token_type":"Bearer","expires_in":$LIFETIME_SECONDS,"id_token":"${idToken(nonce)}"}"""

    fun signedToken(
        issuer: String = uri,
        audience: String = PROBER_AUDIENCE,
        expiresAt: Instant = Instant.now().plusSeconds(LIFETIME_SECONDS),
    ): String {
        val claims =
            JWTClaimsSet.Builder()
                .issuer(issuer)
                .subject("undercurrent-prober")
                .audience(audience)
                .expirationTime(Date.from(expiresAt))
                .build()
        val header = JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.keyID).build()
        return SignedJWT(header, claims).apply { sign(RSASSASigner(key)) }.serialize()
    }

    private fun idToken(nonce: String): String {
        val now = Instant.now()
        val claims =
            JWTClaimsSet.Builder()
                .issuer(uri)
                .subject(SUBJECT)
                .audience("golden-path")
                .issueTime(Date.from(now))
                .expirationTime(Date.from(now.plusSeconds(LIFETIME_SECONDS)))
                .claim("nonce", nonce)
                .build()
        val header = JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.keyID).build()
        return SignedJWT(header, claims).apply { sign(RSASSASigner(key)) }.serialize()
    }

    private fun respond(
        exchange: HttpExchange,
        body: String,
    ) {
        val bytes = body.toByteArray()
        exchange.responseHeaders.add("Content-Type", "application/json")
        exchange.sendResponseHeaders(200, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
    }
}

package dev.kore.bff.session

import com.zaxxer.hikari.HikariDataSource
import dev.kore.bff.PostgresForTests
import dev.kore.bff.TestDatabase
import dev.kore.bff.get
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.startApp
import io.kotest.assertions.nondeterministic.eventually
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.assertions.withClue
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.maps.shouldBeEmpty
import io.kotest.matchers.nulls.shouldBeNull
import io.kotest.matchers.nulls.shouldNotBeNull
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.string.shouldNotContain
import io.kotest.matchers.types.shouldBeInstanceOf
import java.lang.management.ManagementFactory
import java.net.URI
import java.net.http.HttpResponse
import java.time.Duration
import java.util.Base64
import javax.management.ObjectName
import javax.sql.DataSource
import kotlin.time.Duration.Companion.seconds
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.authority.SimpleGrantedAuthority
import org.springframework.security.core.context.SecurityContextImpl
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient
import org.springframework.security.oauth2.client.OAuth2AuthorizedClientService
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken
import org.springframework.security.oauth2.client.oidc.session.OidcSessionInformation
import org.springframework.security.oauth2.core.OAuth2AccessToken
import org.springframework.security.oauth2.core.OAuth2RefreshToken
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest
import org.springframework.security.oauth2.core.oidc.OidcIdToken
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser
import org.springframework.security.web.context.HttpSessionSecurityContextRepository
import org.springframework.security.web.csrf.DefaultCsrfToken
import org.springframework.session.Session
import org.springframework.session.SessionRepository
import org.springframework.session.jdbc.JdbcIndexedSessionRepository

private fun replica(database: TestDatabase): ConfigurableApplicationContext =
    startApp(
        "GOLDEN_PATH_SIGNIN=true",
        "GOLDEN_PATH_BFF_SHARED_SESSION=true",
        "OIDC_ISSUER_URI=${FakeIssuer.uri}",
        "OIDC_CLIENT_ID=golden-path",
        "OIDC_CLIENT_SECRET=test-only-secret-value",
        *database.properties().toTypedArray(),
    )

@Suppress("UNCHECKED_CAST")
private fun repository(context: ConfigurableApplicationContext) =
    context.getBean(SessionRepository::class.java) as SessionRepository<Session>

private fun HttpResponse<String>.sessionCookie(): String =
    headers().allValues("Set-Cookie").single { it.startsWith("SESSION=") }.substringBefore(";")

private fun storedSessionAttributes(context: ConfigurableApplicationContext): String =
    context.getBean(DataSource::class.java).connection.use { connection ->
        connection.createStatement().use { statement ->
            statement.executeQuery("SELECT ATTRIBUTE_BYTES FROM SPRING_SESSION_ATTRIBUTES").use {
                rows ->
                generateSequence { if (rows.next()) rows.getBytes(1) else null }
                    .joinToString("\n") { it.toString(Charsets.ISO_8859_1) }
            }
        }
    }

private fun completedSignIn(replica: ConfigurableApplicationContext): HttpResponse<String> {
    val started = replica.get("/oauth2/authorization/golden-path")
    val query =
        URI.create(started.headers().firstValue("Location").get()).rawQuery.split("&").associate {
            it.substringBefore("=") to it.substringAfter("=")
        }
    return replica.get(
        "/login/oauth2/code/golden-path?code=${query["nonce"]}&state=${query["state"]}",
        started.sessionCookie(),
    )
}

private val signedInUserState: List<String> =
    listOf(
            DefaultOidcUser::class.java,
            OidcIdToken::class.java,
            OidcSessionInformation::class.java,
            OAuth2AuthenticationToken::class.java,
            OAuth2AuthorizationRequest::class.java,
            OAuth2AccessToken::class.java,
            OAuth2RefreshToken::class.java,
            DefaultCsrfToken::class.java,
        )
        .map { it.name }

private fun liveInstancesAfterGarbageCollection(classNames: List<String>): Map<String, Long> {
    val histogram =
        ManagementFactory.getPlatformMBeanServer()
            .invoke(
                ObjectName("com.sun.management:type=DiagnosticCommand"),
                "gcClassHistogram",
                arrayOf<Any?>(null),
                arrayOf(Array<String>::class.java.name),
            ) as String
    return histogram
        .lineSequence()
        .map { it.trim().split(Regex("\\s+")) }
        .filter { it.size > 3 && it[3] in classNames }
        .associate { it[3] to it[1].toLong() }
}

private fun expectTrue(
    condition: Boolean,
    message: String,
) = withClue(message) { condition shouldBe true }

class SessionStoreOnTest :
    DescribeSpec({
        lateinit var first: ConfigurableApplicationContext
        lateinit var second: ConfigurableApplicationContext

        beforeSpec {
            val database = PostgresForTests.migratedDatabase()
            first = replica(database)
            second = replica(database)
        }
        afterSpec {
            first.close()
            second.close()
        }

        describe("sessions with sign-in and the shared session on") {
            it(
                "keeps the sessions in the database, so both replicas start against the one database schema"
            ) {
                first.getBean(DataSource::class.java).shouldNotBeNull()
                repository(first).shouldBeInstanceOf<JdbcIndexedSessionRepository>()
                repository(second).shouldBeInstanceOf<JdbcIndexedSessionRepository>()
            }

            it("lasts 30 minutes from the last request") {
                repository(first).createSession().maxInactiveInterval shouldBe
                    Duration.ofMinutes(30)
            }

            it("deletes expired sessions on a five minute schedule") {
                first.environment.getProperty("spring.session.jdbc.cleanup-cron") shouldBe
                    "0 */5 * * * *"
            }

            it(
                "signs a user in on one replica when a session they got on the other replica is presented"
            ) {
                val session = repository(first).createSession()
                session.setAttribute(
                    HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                    SecurityContextImpl(
                        UsernamePasswordAuthenticationToken(
                            "probe-subject",
                            null,
                            listOf(SimpleGrantedAuthority("ROLE_USER")),
                        )
                    ),
                )
                repository(first).save(session)
                val cookie =
                    "SESSION=" + Base64.getEncoder().encodeToString(session.id.toByteArray())

                val answered = second.get("/api/whoami", cookie)

                answered.statusCode() shouldBe 200
                answered.body() shouldBe """{"signedIn":true}"""
            }

            it(
                "finds the authorization request started on one replica on the replica the callback lands on"
            ) {
                val started = first.get("/oauth2/authorization/golden-path")
                started.statusCode() shouldBe 302
                val cookie =
                    started
                        .headers()
                        .allValues("Set-Cookie")
                        .single { it.startsWith("SESSION=") }
                        .substringBefore(";")
                val id = String(Base64.getDecoder().decode(cookie.removePrefix("SESSION=")))

                val onOtherReplica = repository(second).findById(id).shouldNotBeNull()

                expectTrue(
                    onOtherReplica.attributeNames.any { it.contains("AUTHORIZATION_REQUEST") },
                    onOtherReplica.attributeNames.toString(),
                )
            }

            it(
                "signs a user in on both replicas through a completed callback and keeps no access or refresh token"
            ) {
                val callback = completedSignIn(first)

                callback.statusCode() shouldBe 302
                URI.create(callback.headers().firstValue("Location").get()).path shouldBe "/"
                second.get("/api/whoami", callback.sessionCookie()).statusCode() shouldBe 200
                first
                    .getBean(OAuth2AuthorizedClientService::class.java)
                    .loadAuthorizedClient<OAuth2AuthorizedClient>("golden-path", FakeIssuer.SUBJECT)
                    .shouldBeNull()
                val stored = storedSessionAttributes(first)
                stored shouldContain FakeIssuer.SUBJECT
                stored shouldNotContain FakeIssuer.ACCESS_TOKEN
                stored shouldNotContain FakeIssuer.REFRESH_TOKEN
            }

            it("keeps no signed-in user in the memory of a replica after a completed callback") {
                val callback = completedSignIn(first)
                second.get("/api/whoami", callback.sessionCookie()).statusCode() shouldBe 200

                eventually(5.seconds) {
                    liveInstancesAfterGarbageCollection(signedInUserState).shouldBeEmpty()
                }
            }

            it(
                "gives the session pool the size, minimum idle and timeouts that application.yaml sets"
            ) {
                val pool = first.getBean(DataSource::class.java) as HikariDataSource
                pool.maximumPoolSize shouldBe 5
                pool.minimumIdle shouldBe 1
                pool.connectionTimeout shouldBe 30000L
                pool.validationTimeout shouldBe 5000L
                pool.idleTimeout shouldBe 600000L
                pool.maxLifetime shouldBe 1800000L
                pool.keepaliveTime shouldBe 300000L
            }

            it("sends a request with no session cookie to sign-in and never serves it") {
                val response = second.get("/api/whoami")
                response.statusCode() shouldBe 302
                URI.create(response.headers().firstValue("Location").get()).path shouldBe
                    "/oauth2/authorization/golden-path"
            }
        }
    })

class SessionStoreOffTest :
    DescribeSpec({
        describe("sessions with sign-in or the shared session off") {
            it(
                "has no database and no JDBC session with sign-in off, so the context refreshes with none reachable"
            ) {
                val context = startApp()
                try {
                    context.getBeansOfType(DataSource::class.java).isEmpty() shouldBe true
                    context
                        .getBeansOfType(JdbcIndexedSessionRepository::class.java)
                        .isEmpty() shouldBe true
                    context.get("/actuator/health").statusCode() shouldBe 200
                    context.get("/api/whoami").headers().allValues("Set-Cookie").isEmpty() shouldBe
                        true
                } finally {
                    context.close()
                }
            }

            it(
                "keeps sessions in memory with sign-in on and the shared session off, and the replica still signs in"
            ) {
                val context =
                    startApp(
                        "GOLDEN_PATH_SIGNIN=true",
                        "GOLDEN_PATH_BFF_SHARED_SESSION=false",
                        "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                        "OIDC_CLIENT_ID=golden-path",
                        "OIDC_CLIENT_SECRET=test-only-secret-value",
                    )
                try {
                    context.getBeansOfType(DataSource::class.java).isEmpty() shouldBe true
                    context
                        .getBeansOfType(JdbcIndexedSessionRepository::class.java)
                        .isEmpty() shouldBe true
                    context.get("/actuator/health").statusCode() shouldBe 200
                    val answered = context.get("/api/whoami")
                    answered.statusCode() shouldBe 302
                    URI.create(answered.headers().firstValue("Location").get()).path shouldBe
                        "/oauth2/authorization/golden-path"
                } finally {
                    context.close()
                }
            }

            it(
                "keeps the session cookie host-only, HttpOnly, Secure and SameSite lax when the shared session is off"
            ) {
                val context =
                    startApp(
                        "GOLDEN_PATH_SIGNIN=true",
                        "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                        "OIDC_CLIENT_ID=golden-path",
                        "OIDC_CLIENT_SECRET=test-only-secret-value",
                    )
                try {
                    val started = context.get("/oauth2/authorization/golden-path")
                    val cookie = started.headers().allValues("Set-Cookie").single()
                    cookie.split(";").map { it.trim() }.drop(1).toSet() shouldBe
                        setOf("Path=/", "Secure", "HttpOnly", "SameSite=Lax")
                    cookie.contains("Domain=", ignoreCase = true) shouldBe false
                } finally {
                    context.close()
                }
            }

            it(
                "refuses to start with the shared session on and no database, naming the missing variable"
            ) {
                val error =
                    shouldThrow<Exception> {
                        startApp(
                            "GOLDEN_PATH_SIGNIN=true",
                            "GOLDEN_PATH_BFF_SHARED_SESSION=true",
                            "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                            "OIDC_CLIENT_ID=golden-path",
                            "OIDC_CLIENT_SECRET=test-only-secret-value",
                        )
                    }
                var cause: Throwable? = error
                val messages = mutableListOf<String>()
                while (cause != null) {
                    messages += cause.message.orEmpty()
                    cause = cause.cause
                }
                expectTrue(
                    messages.any { it.contains("SPRING_DATASOURCE_URL is not set") },
                    messages.toString(),
                )
                expectTrue(
                    messages.any { it.contains("golden-path-bff-shared-session") },
                    messages.toString(),
                )
                messages.any { it.contains("test-only") } shouldBe false
            }
        }
    })

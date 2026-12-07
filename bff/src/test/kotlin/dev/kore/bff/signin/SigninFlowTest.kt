package dev.kore.bff.signin

import dev.kore.bff.PostgresForTests
import dev.kore.bff.get
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldNotContain
import java.net.URI
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

@RestController
class PingController {
    @GetMapping("/api/ping") fun ping(): String = PONG

    companion object {
        const val PONG = "pong"
    }
}

class SigninOffFlowTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeSpec { context = startApp() }
        afterSpec { context.close() }

        describe("a request with sign-in off") {
            it("finds the whoami route unregistered, answering 404 with no body") {
                val response = context.get("/api/whoami")
                response.statusCode() shouldBe 404
                response.body() shouldNotContain "signedIn"
            }

            it(
                "answers the health probe and the existing route as before, with no session cookie"
            ) {
                context.get("/actuator/health").statusCode() shouldBe 200
                val ping = context.get("/api/ping")
                ping.statusCode() shouldBe 200
                ping.body() shouldBe "pong"
                ping.headers().allValues("Set-Cookie").shouldBeEmpty()
            }
        }
    })

class SigninOnFlowTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeSpec {
            val database = PostgresForTests.migratedDatabase()
            context =
                startApp(
                    "GOLDEN_PATH_SIGNIN=true",
                    "GOLDEN_PATH_BFF_SHARED_SESSION=true",
                    "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                    "OIDC_CLIENT_ID=golden-path",
                    "OIDC_CLIENT_SECRET=test-only-secret-value",
                    *database.properties().toTypedArray(),
                )
        }
        afterSpec { context.close() }

        describe("a request with sign-in on") {
            it(
                "refuses an unauthenticated request to a protected route and sends it to sign-in, never served"
            ) {
                val response = context.get("/api/ping")
                response.statusCode() shouldBe 302
                URI.create(response.headers().firstValue("Location").orElse("")).path shouldBe
                    "/oauth2/authorization/golden-path"
                response.body() shouldNotContain "pong"
            }

            it(
                "sends an unauthenticated request to the whoami route to sign-in and never answers 200"
            ) {
                val response = context.get("/api/whoami")
                response.statusCode() shouldBe 302
                URI.create(response.headers().firstValue("Location").orElse("")).path shouldBe
                    "/oauth2/authorization/golden-path"
                response.body() shouldNotContain "signedIn"
            }

            it("keeps the health probe public") {
                context.get("/actuator/health").statusCode() shouldBe 200
            }

            it("sets a session cookie that is host-only, HttpOnly, Secure and SameSite lax") {
                val response = context.get("/oauth2/authorization/golden-path")
                val cookie =
                    response.headers().allValues("Set-Cookie").single { it.startsWith("SESSION=") }
                val attributes = cookie.split(";").map { it.trim() }.drop(1)
                attributes.toSet() shouldBe setOf("Path=/", "Secure", "HttpOnly", "SameSite=Lax")
                cookie shouldNotContain "Domain="
            }
        }
    })

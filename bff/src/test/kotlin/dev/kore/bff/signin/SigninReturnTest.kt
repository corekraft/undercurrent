package dev.kore.bff.signin

import dev.kore.bff.get
import dev.kore.bff.port
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import org.springframework.context.ConfigurableApplicationContext

private fun ConfigurableApplicationContext.getAccepting(
    path: String,
    accept: String,
): HttpResponse<String> {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}$path"))
            .header("Accept", accept)
            .GET()
    return HttpClient.newBuilder()
        .followRedirects(HttpClient.Redirect.NEVER)
        .build()
        .send(request.build(), HttpResponse.BodyHandlers.ofString())
}

private fun HttpResponse<String>.sessionCookie(): String? =
    headers().allValues("Set-Cookie").firstOrNull()?.substringBefore(";")

private fun HttpResponse<String>.locationPath(): String =
    URI.create(headers().firstValue("Location").get()).path

private fun ConfigurableApplicationContext.completedSignInAfter(
    refused: HttpResponse<String>
): HttpResponse<String> {
    val refusedCookie = refused.sessionCookie()
    val started = get("/oauth2/authorization/golden-path", refusedCookie)
    val cookie =
        started.sessionCookie() ?: checkNotNull(refusedCookie) { "no session cookie was set" }
    val query =
        URI.create(started.headers().firstValue("Location").get()).rawQuery.split("&").associate {
            it.substringBefore("=") to it.substringAfter("=")
        }
    return get(
        "/login/oauth2/code/golden-path?code=${query["nonce"]}&state=${query["state"]}",
        cookie,
    )
}

class SigninReturnTest :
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

        describe("a sign-in that follows a refused whoami request") {
            it(
                "answers a whoami request that accepts JSON, with no session, with 302 to the sign-in address"
            ) {
                val refused = context.getAccepting("/api/whoami", "application/json")

                refused.statusCode() shouldBe 302
                refused.locationPath() shouldBe "/oauth2/authorization/golden-path"
            }

            it("returns the visitor to the root path, not to the whoami route, after the sign-in") {
                val refused = context.getAccepting("/api/whoami", "application/json")

                val callback = context.completedSignInAfter(refused)

                callback.statusCode() shouldBe 302
                callback.locationPath() shouldBe "/"
            }
        }

        describe("a sign-in that follows a refused request that accepts any type") {
            it(
                "returns the visitor to that request after the sign-in, so the return path is live"
            ) {
                val refused = context.getAccepting("/api/ping", "*/*")

                val callback = context.completedSignInAfter(refused)

                callback.statusCode() shouldBe 302
                callback.locationPath() shouldBe "/api/ping"
            }
        }
    })

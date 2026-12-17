package dev.kore.bff.tiles

import dev.kore.bff.PostgresForTests
import dev.kore.bff.get
import dev.kore.bff.port
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import org.springframework.context.ConfigurableApplicationContext

private fun ConfigurableApplicationContext.postWithToken(
    json: String,
    authorization: String,
): HttpResponse<String> {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}/api/tiles"))
            .header("Content-Type", "application/json")
            .header("Authorization", authorization)
            .POST(HttpRequest.BodyPublishers.ofString(json))
    return HttpClient.newBuilder()
        .followRedirects(HttpClient.Redirect.NEVER)
        .build()
        .send(request.build(), HttpResponse.BodyHandlers.ofString())
}

class ProberTileApiTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeSpec {
            val database = PostgresForTests.migratedDatabase()
            context =
                startApp(
                    "GOLDEN_PATH_SIGNIN=true",
                    "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                    "OIDC_CLIENT_ID=golden-path",
                    "OIDC_CLIENT_SECRET=test-only-secret-value",
                    "PROBER_TOKEN_ISSUER_URI=${FakeIssuer.uri}",
                    "PROBER_TOKEN_AUDIENCE=${FakeIssuer.PROBER_AUDIENCE}",
                    *database.properties().toTypedArray(),
                )
        }
        afterSpec { context.close() }

        describe("the tile write route with sign-in on and the prober's token") {
            it("answers 201, with no redirect, to a board cell written with the prober's token") {
                val write =
                    context.postWithToken(
                        """{"x":3,"y":4,"color":"#ff0000"}""",
                        "Bearer ${FakeIssuer.signedToken()}",
                    )

                write.statusCode() shouldBe 201
                write.headers().firstValue("Location").isPresent shouldBe false
                context.get("/api/tiles").body() shouldBe
                    """{"seq":1,"tiles":[{"x":3,"y":4,"color":"#ff0000"}]}"""
            }
        }
    })

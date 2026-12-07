package dev.kore.bff.tiles

import dev.kore.bff.PostgresForTests
import dev.kore.bff.get
import dev.kore.bff.port
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import org.springframework.context.ConfigurableApplicationContext

private fun ConfigurableApplicationContext.postJson(
    path: String,
    json: String,
): HttpResponse<String> {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}$path"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json))
    return HttpClient.newBuilder()
        .followRedirects(HttpClient.Redirect.NEVER)
        .build()
        .send(request.build(), HttpResponse.BodyHandlers.ofString())
}

class TileApiSignedInTest :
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
                    *database.properties().toTypedArray(),
                )
        }
        afterSpec { context.close() }

        describe("the tile routes with sign-in on and no session") {
            it("answers an empty board with seq 0 before any write") {
                val response = context.get("/api/tiles")
                response.statusCode() shouldBe 200
                response.body() shouldBe """{"seq":0,"tiles":[]}"""
            }

            it(
                "accepts an anonymous write with no CSRF token, and the anonymous read shows the tile"
            ) {
                val write = context.postJson("/api/tiles", """{"x":1,"y":2,"color":"red"}""")
                write.statusCode() shouldBe 201
                write.body() shouldBe """{"seq":1}"""

                val read = context.get("/api/tiles")
                read.statusCode() shouldBe 200
                read.body() shouldBe """{"seq":1,"tiles":[{"x":1,"y":2,"color":"red"}]}"""
            }

            it("answers 400 naming the field for an anonymous write with a bad field") {
                val write = context.postJson("/api/tiles", """{"x":1,"y":2,"color":""}""")
                write.statusCode() shouldBe 400
                write.body() shouldContain "color must be text of 1 to 16 characters"
            }

            it("still sends an anonymous request to whoami to sign-in") {
                val response = context.get("/api/whoami")
                response.statusCode() shouldBe 302
            }
        }
    })

class TileApiNoDatabaseTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeSpec { context = startApp() }
        afterSpec { context.close() }

        describe("the tile routes with no database URL") {
            it("answers 404 for the read, because the app has no tile routes without a database") {
                context.get("/api/tiles").statusCode() shouldBe 404
            }
        }
    })

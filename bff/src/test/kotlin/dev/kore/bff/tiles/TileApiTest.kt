package dev.kore.bff.tiles

import dev.kore.bff.PostgresForTests
import dev.kore.bff.get
import dev.kore.bff.port
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldBeIn
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.string.shouldNotContain
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import org.springframework.context.ConfigurableApplicationContext

private fun ConfigurableApplicationContext.postJson(
    path: String,
    json: String,
    vararg headers: Pair<String, String>,
): HttpResponse<String> {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}$path"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json))
    headers.forEach { (name, value) -> request.header(name, value) }
    return HttpClient.newBuilder()
        .followRedirects(HttpClient.Redirect.NEVER)
        .build()
        .send(request.build(), HttpResponse.BodyHandlers.ofString())
}

private fun ConfigurableApplicationContext.postText(
    path: String,
    text: String,
    vararg headers: Pair<String, String>,
): HttpResponse<String> {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}$path"))
            .header("Content-Type", "text/plain")
            .POST(HttpRequest.BodyPublishers.ofString(text))
    headers.forEach { (name, value) -> request.header(name, value) }
    return HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofString())
}

private fun ConfigurableApplicationContext.preflight(
    path: String,
    origin: String,
    askedHeader: String,
): HttpResponse<String> {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}$path"))
            .method("OPTIONS", HttpRequest.BodyPublishers.noBody())
            .header("Origin", origin)
            .header("Access-Control-Request-Method", "POST")
            .header("Access-Control-Request-Headers", askedHeader)
    return HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofString())
}

private fun ConfigurableApplicationContext.statusOfStream(path: String): Int {
    val request = HttpRequest.newBuilder(URI.create("http://localhost:${port()}$path")).GET()
    return HttpClient.newHttpClient()
        .send(request.build(), HttpResponse.BodyHandlers.ofInputStream())
        .also { it.body().close() }
        .statusCode()
}

private fun tileAt(
    x: Int,
    y: Int,
): String = """{"x":$x,"y":$y,"color":"#ff0000"}"""

private val WRITE_HEADER = "X-Undercurrent-Write" to "1"

private fun HttpResponse<String>.sessionCookie(): String? =
    headers().allValues("Set-Cookie").firstOrNull()?.substringBefore(";")

private fun ConfigurableApplicationContext.startedSignIn(): Pair<String, Map<String, String>> {
    val started = get("/oauth2/authorization/golden-path")
    val query =
        URI.create(started.headers().firstValue("Location").get()).rawQuery.split("&").associate {
            it.substringBefore("=") to it.substringAfter("=")
        }
    return checkNotNull(started.sessionCookie()) { "no session cookie was set" } to query
}

private fun ConfigurableApplicationContext.signedInCookie(): String {
    val (cookie, query) = startedSignIn()
    val callback =
        get("/login/oauth2/code/golden-path?code=${query["nonce"]}&state=${query["state"]}", cookie)
    return checkNotNull(callback.sessionCookie()) { "the sign-in set no session cookie" }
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

            it("answers 401 to a write to a board cell, with no redirect, and stores nothing") {
                val write = context.postJson("/api/tiles", """{"x":1,"y":2,"color":"#ff0000"}""")
                write.statusCode() shouldBe 401
                write.headers().firstValue("Location").isPresent shouldBe false

                context.get("/api/tiles").body() shouldBe """{"seq":0,"tiles":[]}"""
            }

            it("answers 401 and stores nothing when only one of x and y is -1") {
                context.postJson("/api/tiles", tileAt(-1, 0)).statusCode() shouldBe 401
                context.postJson("/api/tiles", tileAt(0, -1)).statusCode() shouldBe 401

                context.get("/api/tiles").body() shouldBe """{"seq":0,"tiles":[]}"""
            }

            it("answers 201 to a write to the probe cell with no header") {
                val write = context.postJson("/api/tiles", tileAt(-1, -1))
                write.statusCode() shouldBe 201
                write.body() shouldBe """{"seq":1}"""

                context.get("/api/tiles").body() shouldBe
                    """{"seq":1,"tiles":[{"x":-1,"y":-1,"color":"#ff0000"}]}"""
            }

            it(
                "answers 401 to a board cell write that carries the write header, and stores nothing"
            ) {
                context.postJson("/api/tiles", tileAt(1, 2), WRITE_HEADER).statusCode() shouldBe 401

                context.get("/api/tiles").body() shouldNotContain """"x":1,"y":2"""
            }

            it("answers 401 to a session cookie with no sign-in") {
                val (cookie, _) = context.startedSignIn()

                context
                    .postJson("/api/tiles", tileAt(1, 2), "Cookie" to cookie, WRITE_HEADER)
                    .statusCode() shouldBe 401
            }

            it("answers 400 naming the field for an anonymous write with a bad field") {
                val write = context.postJson("/api/tiles", """{"x":1,"y":2,"color":""}""")
                write.statusCode() shouldBe 400
                write.body() shouldContain "color must be # and 6 hexadecimal digits"
            }

            it(
                "answers 400 or 401, never a redirect, to a body it cannot read, and stores nothing"
            ) {
                val before = context.get("/api/tiles").body()

                context.postJson("/api/tiles", "{").statusCode() shouldBeIn listOf(400, 401)

                context.get("/api/tiles").body() shouldBe before
            }

            it("answers 400 or 401, never a redirect, to a form's text body, and stores nothing") {
                val before = context.get("/api/tiles").body()

                context.postText("/api/tiles", tileAt(1, 2)).statusCode() shouldBeIn
                    listOf(400, 401)

                context.get("/api/tiles").body() shouldBe before
            }

            it("grants a foreign origin no access in the preflight for the write header") {
                val preflight =
                    context.preflight(
                        "/api/tiles",
                        "https://foreign.example.com",
                        WRITE_HEADER.first,
                    )

                preflight.headers().allValues("Access-Control-Allow-Origin").shouldBeEmpty()
                preflight.headers().allValues("Access-Control-Allow-Headers").shouldBeEmpty()
            }

            it("answers 200 to a read of the tiles and of the events") {
                context.get("/api/tiles").statusCode() shouldBe 200
                context.statusOfStream("/api/events") shouldBe 200
            }

            it("still sends an anonymous request to whoami to sign-in") {
                val response = context.get("/api/whoami")
                response.statusCode() shouldBe 302
            }
        }
    })

class TileApiWithSessionTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext
        lateinit var cookie: String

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
            cookie = context.signedInCookie()
        }
        afterSpec { context.close() }

        describe("a tile write with a session") {
            it("answers 403 with no write header, to a board cell and to the probe cell") {
                listOf(tileAt(1, 2), tileAt(-1, -1)).forEach {
                    context.postJson("/api/tiles", it, "Cookie" to cookie).statusCode() shouldBe 403
                }

                context.get("/api/tiles").body() shouldBe """{"seq":0,"tiles":[]}"""
            }

            it("answers 403 to a different header value, to a board cell and to the probe cell") {
                listOf(tileAt(1, 2), tileAt(-1, -1)).forEach {
                    context
                        .postJson(
                            "/api/tiles",
                            it,
                            "Cookie" to cookie,
                            "X-Undercurrent-Write" to "true",
                        )
                        .statusCode() shouldBe 403
                }

                context.get("/api/tiles").body() shouldBe """{"seq":0,"tiles":[]}"""
            }

            it("answers 403 with no write header to a body it cannot read") {
                context.postJson("/api/tiles", "{", "Cookie" to cookie).statusCode() shouldBe 403
                context
                    .postText("/api/tiles", tileAt(1, 2), "Cookie" to cookie)
                    .statusCode() shouldBe 403

                context.get("/api/tiles").body() shouldBe """{"seq":0,"tiles":[]}"""
            }

            it("leaves Spring's own answer to a body it cannot read with the write header") {
                val notJson = context.postJson("/api/tiles", "{", "Cookie" to cookie, WRITE_HEADER)
                val notAType =
                    context.postText(
                        "/api/tiles",
                        tileAt(1, 2),
                        "Cookie" to cookie,
                        WRITE_HEADER,
                    )

                notJson.statusCode() shouldBe 400
                notJson.body() shouldNotContain "the body must be a tile"
                notAType.statusCode() shouldBe 415
                notAType.body() shouldNotContain "the body must be a tile"
                context.get("/api/tiles").body() shouldBe """{"seq":0,"tiles":[]}"""
            }

            it("answers 201 to a board cell write with the write header") {
                val write =
                    context.postJson("/api/tiles", tileAt(1, 2), "Cookie" to cookie, WRITE_HEADER)

                write.statusCode() shouldBe 201
                write.body() shouldBe """{"seq":1}"""
            }
        }
    })

class TileApiSignInOffTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeSpec {
            val database = PostgresForTests.migratedDatabase()
            context = startApp(*database.properties().toTypedArray())
        }
        afterSpec { context.close() }

        describe("a tile write with sign-in off") {
            it("leaves Spring's own answer to a body it cannot read") {
                val notJson = context.postJson("/api/tiles", "{")
                val notAType = context.postText("/api/tiles", tileAt(1, 2))

                notJson.statusCode() shouldBe 400
                notJson.body() shouldNotContain "the body must be a tile"
                notAType.statusCode() shouldBe 415
                notAType.body() shouldNotContain "the body must be a tile"
            }

            it("answers 201 to a board cell write with no session and no header") {
                context.postJson("/api/tiles", tileAt(1, 2)).statusCode() shouldBe 201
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

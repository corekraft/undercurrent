package dev.kore.bff.cockpit

import dev.kore.bff.PostgresForTests
import dev.kore.bff.TestDatabase
import dev.kore.bff.events.EventRepository
import dev.kore.bff.flags.FlagStates
import dev.kore.bff.get
import dev.kore.bff.port
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.startAppWith
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.ints.shouldBeGreaterThan
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.string.shouldNotContain
import java.io.File
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.sql.DriverManager
import java.time.Duration
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Primary
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder

private const val PUBLISHER_TOKEN = "publisher-token-for-test"
private const val FLAGS_ON =
    """{"undercurrent.cockpit-records":true,"undercurrent.cockpit-ingest":true}"""
private const val IDEA_TITLE = "Read the snapshot schema"
private const val IDEA_KEY = "01JZ8Q3K5M7N9P2R4T6V8W0X1Y"
private const val CONTROL_MARK = "tile-event"

private val SIGNIN =
    arrayOf(
        "GOLDEN_PATH_SIGNIN=true",
        "OIDC_ISSUER_URI=${FakeIssuer.uri}",
        "OIDC_CLIENT_ID=golden-path",
        "OIDC_CLIENT_SECRET=test-only-secret-value",
        "events.heartbeat-interval-ms=100",
    )

open class CockpitFlagsOn {
    @Bean @Primary fun flagsOnForTest(): FlagStates = FlagStates { FLAGS_ON }
}

class PublisherAccepted : CockpitFlagsOn() {
    @Bean
    @Primary
    fun publisherAcceptedForTest(): PublisherCredentialCheck =
        PublisherCredentialCheck(
            JwtDecoder { token ->
                require(token == PUBLISHER_TOKEN) { "not the publisher" }
                Jwt.withTokenValue(token).header("alg", "none").claim("sub", "publisher").build()
            }
        )
}

private fun allWellJson(): String = File("../schema/fixtures/all-well.json").readText()

private fun ConfigurableApplicationContext.postSnapshot(
    authorization: String?
): HttpResponse<String> {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}$INGEST_PATH"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(allWellJson()))
    if (authorization != null) request.header("Authorization", authorization)
    return HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofString())
}

private fun ConfigurableApplicationContext.streamBeforeFirstHeartbeat(): List<String> {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}/api/events"))
            .header("Last-Event-ID", "0")
            .timeout(Duration.ofSeconds(30))
            .GET()
    val response =
        HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofInputStream())
    response.statusCode() shouldBe 200
    return response.body().bufferedReader().use { reader ->
        generateSequence { reader.readLine() }.takeWhile { it != ": heartbeat" }.toList()
    }
}

private fun TestDatabase.recordCount(): Int =
    DriverManager.getConnection(url, username, password).use { connection ->
        connection.createStatement().use { statement ->
            statement.executeQuery("SELECT count(*) FROM record").use { rows ->
                rows.next()
                rows.getInt(1)
            }
        }
    }

private fun shouldHoldNoCockpitRecord(text: String) {
    text shouldNotContain IDEA_TITLE
    text shouldNotContain IDEA_KEY
    text shouldNotContain "schemaVersion"
}

class SignedOutReaderTest :
    DescribeSpec({
        lateinit var database: TestDatabase
        lateinit var context: ConfigurableApplicationContext

        beforeSpec {
            database = PostgresForTests.migratedDatabase()
            context =
                startAppWith(
                    PublisherAccepted::class.java,
                    *database.properties().toTypedArray(),
                    *SIGNIN,
                )
            context
                .getBean(EventRepository::class.java)
                .append("tick", """{"control":"$CONTROL_MARK"}""", 10)
        }
        afterSpec { context.close() }

        describe("a signed-out reader, with the records and ingest flags on and a record stored") {
            it("has a record in the store to leak, which the publisher posted through the ingest") {
                context.postSnapshot("Bearer $PUBLISHER_TOKEN").statusCode() shouldBe 202
                database.recordCount() shouldBeGreaterThan 0
            }

            it("gets no cockpit record from GET /api/events") {
                val frames = context.streamBeforeFirstHeartbeat().joinToString("\n")

                frames shouldContain CONTROL_MARK
                shouldHoldNoCockpitRecord(frames)
            }

            it("gets no cockpit record from GET /api/tiles") {
                val response = context.get("/api/tiles")

                response.statusCode() shouldBe 200
                shouldHoldNoCockpitRecord(response.body())
            }
        }
    })

class BadBearerTokenTest :
    DescribeSpec({
        lateinit var database: TestDatabase
        lateinit var context: ConfigurableApplicationContext

        beforeSpec {
            database = PostgresForTests.migratedDatabase()
            context =
                startAppWith(
                    CockpitFlagsOn::class.java,
                    *database.properties().toTypedArray(),
                    *SIGNIN,
                )
        }
        afterSpec { context.close() }

        describe("POST /api/cockpit/snapshots with the records and ingest flags on") {
            listOf(
                    "no Authorization header" to null,
                    "an empty bearer token" to "Bearer ",
                    "no token after the scheme" to "Bearer",
                    "a bearer token that is not a JWT" to "Bearer not-a-jwt",
                    "a bearer token with three parts that decode to nothing" to "Bearer a.b.c",
                    "another scheme" to "Basic dXNlcjpwYXNz",
                )
                .forEach { (label, authorization) ->
                    it("answers 401 with no body and stores no record for $label") {
                        val response = context.postSnapshot(authorization)

                        response.statusCode() shouldBe 401
                        response.body() shouldBe ""
                        database.recordCount() shouldBe 0
                    }
                }
        }
    })

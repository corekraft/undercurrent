package dev.kore.bff.tiles

import dev.kore.bff.events.EventRepository
import dev.kore.bff.events.EventSettings
import dev.kore.bff.signin.FakeIssuer
import dev.kore.bff.signin.SigninSettings
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import java.security.Principal
import java.time.Instant
import org.springframework.http.HttpHeaders
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import tools.jackson.databind.json.JsonMapper

private const val RED_TILE = """{"x":1,"y":2,"color":"#ff0000"}"""

private fun cellBody(
    x: Int,
    y: Int,
): String = """{"x":$x,"y":$y,"color":"#ff0000"}"""

private val SIGNIN_ON = SigninSettings.Enabled("issuer", "client", "test-only-secret-value")

private val PROBER_CHECK =
    ProberCredentialCheck(proberJwtDecoder(FakeIssuer.uri, FakeIssuer.PROBER_AUDIENCE))

private fun bearer(token: String): String = "Bearer $token"

private fun mockMvcFor(
    repository: EventRepository,
    signin: SigninSettings = SigninSettings.Disabled,
    prober: ProberCredentialCheck = ProberCredentialCheck(null),
): MockMvc {
    val mapper = JsonMapper.builder().build()
    val controller =
        TileController(
            repository,
            EventSettings(10000L),
            TileSnapshot(repository, mapper),
            mapper,
            signin,
            prober,
        )
    return MockMvcBuilders.standaloneSetup(controller).build()
}

private fun MockMvc.writeTile(
    body: String,
    writer: Principal? = null,
    writeHeader: String? = null,
    contentType: MediaType = MediaType.APPLICATION_JSON,
    authorization: String? = null,
): MockHttpServletResponse {
    val request = post("/api/tiles").contentType(contentType).content(body)
    if (writer != null) request.principal(writer)
    if (writeHeader != null) request.header("X-Undercurrent-Write", writeHeader)
    if (authorization != null) request.header(HttpHeaders.AUTHORIZATION, authorization)
    return perform(request).andReturn().response
}

private fun warmUpTheRoutes() {
    val repository = mockk<EventRepository>()
    every { repository.append(any(), any(), any()) } returns 1L
    every { repository.maxSeq() } returns 0L
    every { repository.readAfter(0L) } returns emptyList()
    val routes = mockMvcFor(repository, SIGNIN_ON)
    routes.writeTile(RED_TILE, writer = Principal { "warm-up" }, writeHeader = "1")
    routes.writeTile("{")
    routes.perform(get("/api/tiles"))
    verify { repository.append(any(), any(), any()) }
}

class TileControllerTest :
    DescribeSpec({
        beforeSpec { warmUpTheRoutes() }

        describe("the tile write route") {
            it("answers 201 with the seq of the stored tile event when the tile is valid") {
                val repository = mockk<EventRepository>()
                every { repository.append(any(), any(), any()) } returns 7L

                val response = mockMvcFor(repository).writeTile(RED_TILE)

                response.status shouldBe 201
                response.contentAsString shouldBe """{"seq":7}"""
            }

            it("appends one tile event and passes the events retention setting as keepNewest") {
                val repository = mockk<EventRepository>()
                every { repository.append(any(), any(), any()) } returns 1L

                mockMvcFor(repository).writeTile(RED_TILE)

                verify(exactly = 1) { repository.append("tile", RED_TILE, 10000L) }
            }

            it("answers 400 naming the color field and stores nothing when color is missing") {
                val repository = mockk<EventRepository>()

                val response = mockMvcFor(repository).writeTile("""{"x":1,"y":2}""")

                response.status shouldBe 400
                response.contentAsString shouldContain "color is required"
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }

            listOf(0 to 0, 15 to 15, -1 to -1).forEach { (x, y) ->
                it("answers 201 when the cell is ($x,$y), on the board or the probe cell") {
                    val repository = mockk<EventRepository>()
                    every { repository.append(any(), any(), any()) } returns 4L

                    val response = mockMvcFor(repository).writeTile(cellBody(x, y))

                    response.status shouldBe 201
                    verify(exactly = 1) { repository.append("tile", cellBody(x, y), 10000L) }
                }
            }

            listOf(16 to 0, 0 to 16, -1 to 0, 0 to -1, -2 to -2).forEach { (x, y) ->
                it("answers 400 and stores nothing when the cell is ($x,$y), off the board") {
                    val repository = mockk<EventRepository>()

                    val response = mockMvcFor(repository).writeTile(cellBody(x, y))

                    response.status shouldBe 400
                    response.contentAsString shouldContain "x and y must be 0 to 15, or both -1"
                    verify(exactly = 0) { repository.append(any(), any(), any()) }
                }
            }

            it("answers 400 naming the x field when x is not a whole number") {
                val repository = mockk<EventRepository>()

                val response =
                    mockMvcFor(repository).writeTile("""{"x":"one","y":2,"color":"#ff0000"}""")

                response.status shouldBe 400
                response.contentAsString shouldContain "x must be a whole number"
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }

            listOf("#1f6feb", "#1F6FEB").forEach { colour ->
                it("answers 201 and stores the colour as sent when the colour is $colour") {
                    val repository = mockk<EventRepository>()
                    every { repository.append(any(), any(), any()) } returns 2L
                    val body = """{"x":1,"y":2,"color":"$colour"}"""

                    val response = mockMvcFor(repository).writeTile(body)

                    response.status shouldBe 201
                    verify(exactly = 1) { repository.append("tile", body, 10000L) }
                }
            }

            listOf("red", "#fff", "#12345g", "#1234567", "").forEach { colour ->
                it(
                    "answers 400 naming the color field and stores nothing when the colour is \"$colour\""
                ) {
                    val repository = mockk<EventRepository>()

                    val response =
                        mockMvcFor(repository).writeTile("""{"x":1,"y":2,"color":"$colour"}""")

                    response.status shouldBe 400
                    response.contentAsString shouldContain
                        "color must be # and 6 hexadecimal digits"
                    verify(exactly = 0) { repository.append(any(), any(), any()) }
                }
            }

            it("answers 400 naming the color field and stores nothing when color is a number") {
                val repository = mockk<EventRepository>()

                val response = mockMvcFor(repository).writeTile("""{"x":1,"y":2,"color":5}""")

                response.status shouldBe 400
                response.contentAsString shouldContain "color must be # and 6 hexadecimal digits"
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }
        }

        describe("the tile write route with sign-in on") {
            val someone = Principal { "probe-subject" }

            it("answers 401 with no body and stores nothing when no user is signed in") {
                val repository = mockk<EventRepository>()

                val response = mockMvcFor(repository, SIGNIN_ON).writeTile(RED_TILE)

                response.status shouldBe 401
                response.contentAsString shouldBe ""
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }

            it("answers 403 and stores nothing when a signed-in user sends no write header") {
                val repository = mockk<EventRepository>()

                val response =
                    mockMvcFor(repository, SIGNIN_ON).writeTile(RED_TILE, writer = someone)

                response.status shouldBe 403
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }

            it("stores the tile of a signed-in user who sends the write header") {
                val repository = mockk<EventRepository>()
                every { repository.append(any(), any(), any()) } returns 3L

                val response =
                    mockMvcFor(repository, SIGNIN_ON)
                        .writeTile(RED_TILE, writer = someone, writeHeader = "1")

                response.status shouldBe 201
                verify(exactly = 1) { repository.append("tile", RED_TILE, 10000L) }
            }

            it("answers 400 and stores nothing when a body with x twice keeps an off-board cell") {
                val repository = mockk<EventRepository>()

                val response =
                    mockMvcFor(repository, SIGNIN_ON)
                        .writeTile("""{"x":-1,"y":-1,"color":"#ff0000","x":1}""")

                response.status shouldBe 400
                response.contentAsString shouldContain "x and y must be 0 to 15, or both -1"
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }
        }

        describe("a tile write whose body cannot be read") {
            val someone = Principal { "probe-subject" }
            val unreadable =
                listOf(
                    Triple("{", MediaType.APPLICATION_JSON, 400),
                    Triple(RED_TILE, MediaType.TEXT_PLAIN, 415),
                )

            unreadable.forEach { (body, contentType, springStatus) ->
                it("answers 400 naming the body for $contentType with sign-in on and no user") {
                    val repository = mockk<EventRepository>()

                    val response =
                        mockMvcFor(repository, SIGNIN_ON).writeTile(body, contentType = contentType)

                    response.status shouldBe 400
                    response.contentAsString shouldBe
                        """{"error":"the body must be a tile as a JSON object"}"""
                    verify(exactly = 0) { repository.append(any(), any(), any()) }
                }

                it("leaves Spring's $springStatus for $contentType with sign-in off") {
                    val repository = mockk<EventRepository>()

                    val response = mockMvcFor(repository).writeTile(body, contentType = contentType)

                    response.status shouldBe springStatus
                    response.contentAsString shouldBe ""
                    verify(exactly = 0) { repository.append(any(), any(), any()) }
                }

                it("leaves Spring's $springStatus for $contentType from a user with the header") {
                    val repository = mockk<EventRepository>()

                    val response =
                        mockMvcFor(repository, SIGNIN_ON)
                            .writeTile(
                                body,
                                writer = someone,
                                writeHeader = "1",
                                contentType = contentType,
                            )

                    response.status shouldBe springStatus
                    response.contentAsString shouldBe ""
                    verify(exactly = 0) { repository.append(any(), any(), any()) }
                }

                listOf(null, "true").forEach { header ->
                    it("answers 403 for $contentType from a user with header $header") {
                        val repository = mockk<EventRepository>()

                        val response =
                            mockMvcFor(repository, SIGNIN_ON)
                                .writeTile(
                                    body,
                                    writer = someone,
                                    writeHeader = header,
                                    contentType = contentType,
                                )

                        response.status shouldBe 403
                        response.contentAsString shouldBe ""
                        verify(exactly = 0) { repository.append(any(), any(), any()) }
                    }
                }
            }

            it("answers 403, not 400, to a bad field from a user with no write header") {
                val repository = mockk<EventRepository>()

                val response =
                    mockMvcFor(repository, SIGNIN_ON)
                        .writeTile("""{"x":1,"y":2}""", writer = someone)

                response.status shouldBe 403
                response.contentAsString shouldBe ""
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }
        }

        describe("the tile write route with a bearer token") {
            val someone = Principal { "probe-subject" }
            val wrongIssuer = FakeIssuer.signedToken(issuer = "https://elsewhere.example")
            val expired = FakeIssuer.signedToken(expiresAt = Instant.now().minusSeconds(300))

            it("answers 201 and stores the tile for the prober's token, with sign-in on or off") {
                listOf(SIGNIN_ON, SigninSettings.Disabled).forEach { signin ->
                    val repository = mockk<EventRepository>()
                    every { repository.append(any(), any(), any()) } returns 5L

                    val response =
                        mockMvcFor(repository, signin, PROBER_CHECK)
                            .writeTile(RED_TILE, authorization = bearer(FakeIssuer.signedToken()))

                    response.status shouldBe 201
                    verify(exactly = 1) { repository.append("tile", RED_TILE, 10000L) }
                }
            }

            listOf(
                    "another issuer" to wrongIssuer,
                    "another audience" to FakeIssuer.signedToken(audience = "golden-path"),
                    "an expired token" to expired,
                )
                .forEach { (name, token) ->
                    it("answers 401 with no body, and stores nothing, for $name") {
                        val repository = mockk<EventRepository>()

                        val response =
                            mockMvcFor(repository, SIGNIN_ON, PROBER_CHECK)
                                .writeTile(RED_TILE, authorization = bearer(token))

                        response.status shouldBe 401
                        response.contentAsString shouldBe ""
                        verify(exactly = 0) { repository.append(any(), any(), any()) }
                    }
                }

            it("answers 401 to a bad token even from a signed-in user with the write header") {
                val repository = mockk<EventRepository>()

                val response =
                    mockMvcFor(repository, SIGNIN_ON, PROBER_CHECK)
                        .writeTile(
                            RED_TILE,
                            writer = someone,
                            writeHeader = "1",
                            authorization = bearer(wrongIssuer),
                        )

                response.status shouldBe 401
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }

            it("answers 401, not 400, to a bad token sent with a body it cannot read") {
                val repository = mockk<EventRepository>()

                val response =
                    mockMvcFor(repository, SIGNIN_ON, PROBER_CHECK)
                        .writeTile("{", authorization = bearer(expired))

                response.status shouldBe 401
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }

            it("answers 400 naming the field for the prober's token with a bad field") {
                val repository = mockk<EventRepository>()

                val response =
                    mockMvcFor(repository, SIGNIN_ON, PROBER_CHECK)
                        .writeTile(
                            """{"x":1,"y":2}""",
                            authorization = bearer(FakeIssuer.signedToken()),
                        )

                response.status shouldBe 400
                response.contentAsString shouldContain "color is required"
            }
        }

        describe("the tile read route") {
            it("answers an empty board with an empty list of tiles and seq 0") {
                val repository = mockk<EventRepository>()
                every { repository.maxSeq() } returns 0L
                every { repository.readAfter(0L) } returns emptyList()

                val response =
                    mockMvcFor(repository).perform(get("/api/tiles")).andReturn().response

                response.status shouldBe 200
                response.contentAsString shouldBe """{"seq":0,"tiles":[]}"""
            }
        }
    })

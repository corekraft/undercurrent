package dev.kore.bff.tiles

import dev.kore.bff.events.EventRepository
import dev.kore.bff.events.EventSettings
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import tools.jackson.databind.json.JsonMapper

private const val RED_TILE = """{"x":1,"y":2,"color":"red"}"""

private fun mockMvcFor(repository: EventRepository): MockMvc {
    val mapper = JsonMapper.builder().build()
    val controller =
        TileController(
            repository,
            EventSettings(10000L),
            TileSnapshot(repository, mapper),
            mapper,
        )
    return MockMvcBuilders.standaloneSetup(controller).build()
}

private fun MockMvc.writeTile(body: String) =
    perform(post("/api/tiles").contentType(MediaType.APPLICATION_JSON).content(body))
        .andReturn()
        .response

class TileControllerTest :
    DescribeSpec({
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

            it("answers 400 naming the x field when x is not a whole number") {
                val repository = mockk<EventRepository>()

                val response =
                    mockMvcFor(repository).writeTile("""{"x":"one","y":2,"color":"red"}""")

                response.status shouldBe 400
                response.contentAsString shouldContain "x must be a whole number"
                verify(exactly = 0) { repository.append(any(), any(), any()) }
            }

            it("answers 400 naming the color field when color is longer than 16 characters") {
                val repository = mockk<EventRepository>()

                val response =
                    mockMvcFor(repository)
                        .writeTile("""{"x":1,"y":2,"color":"abcdefghijklmnopq"}""")

                response.status shouldBe 400
                response.contentAsString shouldContain "color must be text of 1 to 16 characters"
                verify(exactly = 0) { repository.append(any(), any(), any()) }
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

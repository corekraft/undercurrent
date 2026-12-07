package dev.kore.bff.tiles

import dev.kore.bff.events.EventRepository
import dev.kore.bff.events.EventSettings
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.ArgumentMatchers.anyString
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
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
                val repository = mock(EventRepository::class.java)
                given(repository.append(anyString(), anyString(), anyLong())).willReturn(7L)

                val response = mockMvcFor(repository).writeTile(RED_TILE)

                response.status shouldBe 201
                response.contentAsString shouldBe """{"seq":7}"""
            }

            it("appends one tile event and passes the events retention setting as keepNewest") {
                val repository = mock(EventRepository::class.java)
                given(repository.append(anyString(), anyString(), anyLong())).willReturn(1L)

                mockMvcFor(repository).writeTile(RED_TILE)

                verify(repository, times(1)).append("tile", RED_TILE, 10000L)
            }

            it("answers 400 naming the color field and stores nothing when color is missing") {
                val repository = mock(EventRepository::class.java)

                val response = mockMvcFor(repository).writeTile("""{"x":1,"y":2}""")

                response.status shouldBe 400
                response.contentAsString shouldContain "color is required"
                verify(repository, never()).append(anyString(), anyString(), anyLong())
            }

            it("answers 400 naming the x field when x is not a whole number") {
                val repository = mock(EventRepository::class.java)

                val response =
                    mockMvcFor(repository).writeTile("""{"x":"one","y":2,"color":"red"}""")

                response.status shouldBe 400
                response.contentAsString shouldContain "x must be a whole number"
                verify(repository, never()).append(anyString(), anyString(), anyLong())
            }

            it("answers 400 naming the color field when color is longer than 16 characters") {
                val repository = mock(EventRepository::class.java)

                val response =
                    mockMvcFor(repository)
                        .writeTile("""{"x":1,"y":2,"color":"abcdefghijklmnopq"}""")

                response.status shouldBe 400
                response.contentAsString shouldContain "color must be text of 1 to 16 characters"
                verify(repository, never()).append(anyString(), anyString(), anyLong())
            }
        }

        describe("the tile read route") {
            it("answers an empty board with an empty list of tiles and seq 0") {
                val repository = mock(EventRepository::class.java)
                given(repository.maxSeq()).willReturn(0L)
                given(repository.readAfter(0L)).willReturn(emptyList())

                val response =
                    mockMvcFor(repository).perform(get("/api/tiles")).andReturn().response

                response.status shouldBe 200
                response.contentAsString shouldBe """{"seq":0,"tiles":[]}"""
            }
        }
    })

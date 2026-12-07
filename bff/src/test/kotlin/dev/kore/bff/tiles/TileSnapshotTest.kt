package dev.kore.bff.tiles

import dev.kore.bff.events.Event
import dev.kore.bff.events.EventRepository
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import java.time.Instant
import org.mockito.BDDMockito.given
import org.mockito.Mockito.inOrder
import org.mockito.Mockito.mock
import tools.jackson.databind.json.JsonMapper

private val WRITTEN_AT: Instant = Instant.parse("2026-12-07T12:00:00Z")

private fun tileEvent(
    seq: Long,
    x: Int,
    y: Int,
    color: String,
): Event = Event(seq, "tile", """{"x":$x,"y":$y,"color":"$color"}""", WRITTEN_AT)

private fun repositoryHolding(
    maxSeq: Long,
    events: List<Event>,
): EventRepository {
    val repository = mock(EventRepository::class.java)
    given(repository.maxSeq()).willReturn(maxSeq)
    given(repository.readAfter(0L)).willReturn(events)
    return repository
}

class TileSnapshotTest :
    DescribeSpec({
        val mapper = JsonMapper.builder().build()

        describe("the tile snapshot") {
            it(
                "keeps one tile for a position written twice, the later write winning, with the highest seq"
            ) {
                val repository =
                    repositoryHolding(
                        maxSeq = 2L,
                        events =
                            listOf(
                                tileEvent(1L, 1, 2, "red"),
                                tileEvent(2L, 1, 2, "blue"),
                            ),
                    )

                val board = TileSnapshot(repository, mapper).read()

                board shouldBe TileBoard(seq = 2L, tiles = listOf(Tile(1, 2, "blue")))
            }

            it("keeps one tile for each position that has a write") {
                val repository =
                    repositoryHolding(
                        maxSeq = 2L,
                        events =
                            listOf(
                                tileEvent(1L, 1, 2, "red"),
                                tileEvent(2L, 3, 4, "blue"),
                            ),
                    )

                val board = TileSnapshot(repository, mapper).read()

                board.tiles shouldContainExactly listOf(Tile(1, 2, "red"), Tile(3, 4, "blue"))
            }

            it("answers seq 0 and no tile for an empty board") {
                val repository = repositoryHolding(maxSeq = 0L, events = emptyList())

                TileSnapshot(repository, mapper).read() shouldBe
                    TileBoard(seq = 0L, tiles = emptyList())
            }

            it("ignores an event of another kind, so only tile events shape the board") {
                val repository =
                    repositoryHolding(
                        maxSeq = 2L,
                        events =
                            listOf(
                                Event(1L, "chat", """{"x":1,"y":2,"color":"green"}""", WRITTEN_AT),
                                tileEvent(2L, 1, 2, "red"),
                            ),
                    )

                TileSnapshot(repository, mapper).read().tiles shouldContainExactly
                    listOf(Tile(1, 2, "red"))
            }

            it("reads the highest seq before it reads the events") {
                val repository =
                    repositoryHolding(maxSeq = 1L, events = listOf(tileEvent(1L, 1, 2, "red")))

                TileSnapshot(repository, mapper).read()

                val order = inOrder(repository)
                order.verify(repository).maxSeq()
                order.verify(repository).readAfter(0L)
            }
        }
    })

package dev.kore.bff.events

import dev.kore.bff.PostgresForTests
import dev.kore.bff.withPool
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import org.jdbi.v3.core.Jdbi

private fun <T> withTrimmedRepository(block: (EventRepository) -> T): T =
    withPool(PostgresForTests.migratedDatabase()) { pool ->
        block(EventRepository(Jdbi.create(pool)))
    }

private fun EventRepository.writeTile(
    x: Int,
    y: Int,
    keepNewest: Long = 2,
    color: String = "red",
): Long = append("tile", """{"x":$x,"y":$y,"color":"$color"}""", keepNewest)

private fun EventRepository.writeTicks(
    count: Int,
    keepNewest: Long = 2,
) = repeat(count) { append("tick", "{}", keepNewest) }

private fun EventRepository.storedSeqs(): List<Long> = readAfter(0).map { it.seq }

private fun EventRepository.framesFor(lastEventId: Long): List<String> {
    val frames = FakeFrames()
    EventDispatcher(this).subscribe(lastEventId, frames)
    return frames.puts.map { it.substringBefore("\ndata:") }
}

private val OUTSIDE_THE_BOARD = listOf(16 to 0, 0 to 16, -1 to 0, 0 to -1, -1 to -1)

class EventTrimTest :
    DescribeSpec({
        describe("the trim of old events") {
            it("keeps the old tile write of the cells (0,0) and (15,15)") {
                withTrimmedRepository { repository ->
                    repository.writeTile(0, 0)
                    repository.writeTile(15, 15)
                    repository.writeTicks(3)

                    repository.storedSeqs() shouldContainExactly listOf(1L, 2L, 4L, 5L)
                }
            }

            OUTSIDE_THE_BOARD.forEach { (x, y) ->
                it("deletes an old tile write of ($x,$y), which is not a board cell") {
                    withTrimmedRepository { repository ->
                        repository.writeTile(x, y)
                        repository.writeTicks(2)

                        repository.storedSeqs() shouldContainExactly listOf(2L, 3L)
                    }
                }
            }

            it("deletes an old event of a different kind, even when it names a board cell") {
                withTrimmedRepository { repository ->
                    repository.append("chat", """{"x":1,"y":1}""", 2)
                    repository.writeTicks(2)

                    repository.storedSeqs() shouldContainExactly listOf(2L, 3L)
                }
            }

            it("keeps a tile write when a later event of a different kind names its cell") {
                withTrimmedRepository { repository ->
                    repository.writeTile(1, 1)
                    repository.append("chat", """{"x":1,"y":1}""", 2)
                    repository.writeTicks(2)

                    repository.storedSeqs() shouldContainExactly listOf(1L, 3L, 4L)
                }
            }

            it("deletes the first of two old writes of a cell and keeps the second") {
                withTrimmedRepository { repository ->
                    repository.writeTile(0, 0, color = "red")
                    repository.writeTile(0, 0, color = "blue")
                    repository.writeTicks(3)

                    repository.storedSeqs() shouldContainExactly listOf(2L, 4L, 5L)
                    repository.readAfter(0).first().payload shouldBe
                        """{"x": 0, "y": 0, "color": "blue"}"""
                }
            }

            it("deletes an old write when a later write of its cell is among the newest rows") {
                withTrimmedRepository { repository ->
                    repository.writeTile(0, 0)
                    repository.writeTicks(1)
                    repository.writeTile(0, 0)

                    repository.storedSeqs() shouldContainExactly listOf(2L, 3L)
                }
            }

            it("keeps every row above the new seq minus keepNewest, superseded writes included") {
                withTrimmedRepository { repository ->
                    repeat(4) { repository.writeTile(0, 0, keepNewest = 3) }

                    repository.storedSeqs() shouldContainExactly listOf(2L, 3L, 4L)
                }
            }
        }

        describe("the reset after the retention is raised") {
            it("still resets a cursor below the trim point, although an older tile row is stored") {
                withTrimmedRepository { repository ->
                    repository.writeTile(0, 0)
                    repository.writeTicks(4)
                    repository.writeTicks(1, keepNewest = 100)
                    repository.storedSeqs() shouldContainExactly listOf(1L, 4L, 5L, 6L)

                    repository.framesFor(lastEventId = 2) shouldContainExactly
                        listOf("event: reset")
                }
            }

            it("replays without a reset for a cursor at the trim point") {
                withTrimmedRepository { repository ->
                    repository.writeTile(0, 0)
                    repository.writeTicks(4)
                    repository.writeTicks(1, keepNewest = 100)

                    repository.framesFor(lastEventId = 3) shouldContainExactly
                        listOf(
                            "id: 4\nevent: tick",
                            "id: 5\nevent: tick",
                            "id: 6\nevent: tick",
                        )
                }
            }
        }
    })

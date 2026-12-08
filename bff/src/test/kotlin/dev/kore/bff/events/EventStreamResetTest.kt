package dev.kore.bff.events

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe

class EventStreamResetTest :
    DescribeSpec({
        describe("the event stream when Last-Event-ID is older than the kept events") {
            it("sends one reset with the newest kept seq and no replay below the trim point") {
                val table = FakeTable((100L..102L).toList())

                val served =
                    serveUntilPoll(
                        EventDispatcher(table.repository),
                        lastEventId = 50L,
                        closeAtPoll = 2,
                    )

                eventFrames(served.sent) shouldContainExactly listOf(resetFrame(102L))
            }

            it("writes the reset with no id line and the newest kept seq as data, the cursor") {
                val table = FakeTable((100L..102L).toList())

                val served =
                    serveUntilPoll(
                        EventDispatcher(table.repository),
                        lastEventId = 50L,
                        closeAtPoll = 2,
                    )

                val reset = served.sent.filter { frame -> frame.contains("event: reset") }
                reset.size shouldBe 1
                reset.single().lines().none { line -> line.startsWith("id:") } shouldBe true
                reset.single() shouldBe resetFrame(102L)
            }

            it("sends the reset first, then an event fanned out after it, and no kept event") {
                val table = FakeTable((100L..102L).toList())
                val dispatcher = EventDispatcher(table.repository)

                val served =
                    serveUntilPoll(dispatcher, lastEventId = 50L, closeAtPoll = 3) { pollNumber ->
                        if (pollNumber == 1) {
                            table.add(103L)
                            dispatcher.onEvent(103L)
                        }
                    }

                eventFrames(served.sent) shouldContainExactly
                    listOf(resetFrame(102L), tickFrame(103L))
            }

            it("replays the unbroken run and sends no reset when the id is one below its start") {
                val table = FakeTable((100L..102L).toList())

                val served =
                    serveUntilPoll(
                        EventDispatcher(table.repository),
                        lastEventId = 99L,
                        closeAtPoll = 4,
                    )

                eventFrames(served.sent) shouldContainExactly
                    listOf(tickFrame(100L), tickFrame(101L), tickFrame(102L))
            }

            listOf(1L, 8L).forEach { cursor ->
                it("sends cursor $cursor one reset with data 12 when seq 9 has no row") {
                    val table = FakeTable(listOf(1L, 5L, 6L, 10L, 11L, 12L))

                    val served =
                        serveUntilPoll(
                            EventDispatcher(table.repository),
                            lastEventId = cursor,
                            closeAtPoll = 2,
                        )

                    eventFrames(served.sent) shouldContainExactly listOf(resetFrame(12L))
                }
            }

            it("sends cursor 9 the events 10, 11 and 12 and no reset when seq 9 has no row") {
                val table = FakeTable(listOf(1L, 5L, 6L, 10L, 11L, 12L))

                val served =
                    serveUntilPoll(
                        EventDispatcher(table.repository),
                        lastEventId = 9L,
                        closeAtPoll = 4,
                    )

                eventFrames(served.sent) shouldContainExactly
                    listOf(tickFrame(10L), tickFrame(11L), tickFrame(12L))
            }

            it("sends no reset when the table is empty, because it has no trim point") {
                val table = FakeTable()

                val served =
                    serveUntilPoll(
                        EventDispatcher(table.repository),
                        lastEventId = 50L,
                        closeAtPoll = 1,
                    )

                eventFrames(served.sent).shouldBeEmpty()
            }
        }
    })

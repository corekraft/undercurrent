package dev.kore.bff.events

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe

class EventStreamResetTest :
    DescribeSpec({
        describe("the event stream when Last-Event-ID is older than the kept events") {
            it(
                "sends one reset with the newest kept seq and no replay below the oldest kept id minus 1"
            ) {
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

            it("replays from the oldest kept id and sends no reset when the id is one below it") {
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

            it("sends no reset when the table is empty, because it has no oldest id") {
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

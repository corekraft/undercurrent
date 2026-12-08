package dev.kore.bff.events

import dev.kore.bff.platform.PlatformFacts
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe

class EventStreamTest :
    DescribeSpec({
        describe("the event stream replay") {
            it("sends the events above Last-Event-ID 5, as 6, 7 and 8, and none at or below 5") {
                val table = FakeTable((1L..8L).toList())

                val served =
                    serveUntilPoll(
                        EventDispatcher(table.repository),
                        lastEventId = 5L,
                        closeAtPoll = 4,
                    )

                eventFrames(served.sent).map(::idLine) shouldContainExactly
                    listOf("id: 6", "id: 7", "id: 8")
            }

            it("sends no replay when no Last-Event-ID is given, and starts at the next new event") {
                val table = FakeTable((1L..8L).toList())
                val dispatcher = EventDispatcher(table.repository)

                val served =
                    serveUntilPoll(dispatcher, lastEventId = null, closeAtPoll = 2) { pollNumber ->
                        if (pollNumber == 1) {
                            table.add(9L)
                            dispatcher.onEvent(9L)
                        }
                    }

                eventFrames(served.sent) shouldContainExactly listOf(tickFrame(9L))
            }

            it(
                "waits one heartbeat interval at a time, and sends an event fanned out during a wait"
            ) {
                val table = FakeTable((1L..8L).toList())
                val dispatcher = EventDispatcher(table.repository)

                val served =
                    serveUntilPoll(dispatcher, lastEventId = 8L, closeAtPoll = 2) { pollNumber ->
                        if (pollNumber == 1) {
                            table.add(9L)
                            dispatcher.onEvent(9L)
                        }
                    }

                served.queue.waits shouldContainExactly
                    listOf(HEARTBEAT_INTERVAL, HEARTBEAT_INTERVAL)
                eventFrames(served.sent) shouldContainExactly listOf(tickFrame(9L))
            }

            it(
                "starts each event with an id line that holds its seq, then its event name and its data"
            ) {
                val table = FakeTable((1L..3L).toList())

                val served =
                    serveUntilPoll(
                        EventDispatcher(table.repository),
                        lastEventId = 0L,
                        closeAtPoll = 4,
                    )

                eventFrames(served.sent) shouldContainExactly
                    listOf(tickFrame(1L), tickFrame(2L), tickFrame(3L))
            }

            it("reads the table once, when the stream opens, and on no timer while it waits") {
                val table = FakeTable((1L..3L).toList())

                serveUntilPoll(EventDispatcher(table.repository), lastEventId = 0L, closeAtPoll = 6)

                table.reads shouldContainExactly listOf(0L)
            }
        }

        describe("the platform event frame") {
            it(
                "writes one JSON object on its data line, with quotes and backslashes escaped, and the seq last"
            ) {
                platformFrameOf(
                    PlatformFacts(pod = "pod\"a", digest = "sha\\256"),
                    seq = 7L,
                ) shouldBe
                    listOf(
                            "event: platform",
                            """data: {"pod": "pod\"a", "digest": "sha\\256", "seq": 7}""",
                            "",
                            "",
                        )
                        .joinToString("\n")
            }
        }
    })

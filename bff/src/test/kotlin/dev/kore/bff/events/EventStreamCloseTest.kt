package dev.kore.bff.events

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe

class EventStreamCloseTest :
    DescribeSpec({
        describe("the close of an event stream") {
            it(
                "ends the response once, cleanly, when the stream is closed cleanly, and is no longer open after"
            ) {
                val table = FakeTable()
                val dispatcher = EventDispatcher(table.repository)
                lateinit var stream: EventStream
                val queue = FakeFrames { pollNumber -> if (pollNumber == 1) stream.closeCleanly() }
                val subscription = dispatcher.subscribe(null, queue)
                var responseEnds = 0
                stream =
                    EventStream(
                        subscription,
                        HEARTBEAT_INTERVAL,
                        testPlatformFrame(seq = 0L),
                        completeResponse = { responseEnds += 1 },
                    )

                stream.serve {}

                responseEnds shouldBe 1
                stream.open shouldBe false
            }

            it("ends the response once when it is forced closed, and takes no event after that") {
                val table = FakeTable((1L..3L).toList())
                val dispatcher = EventDispatcher(table.repository)
                val queue = FakeFrames()
                val subscription = dispatcher.subscribe(0L, queue)
                var responseEnds = 0
                val stream =
                    EventStream(
                        subscription,
                        HEARTBEAT_INTERVAL,
                        testPlatformFrame(seq = 3L),
                        completeResponse = { responseEnds += 1 },
                    )

                stream.forceClose()
                stream.serve {}
                stream.forceClose()

                responseEnds shouldBe 1
                stream.open shouldBe false
                subscription.closed shouldBe true
            }
        }
    })

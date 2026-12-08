package dev.kore.bff.events

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import java.io.IOException

class EventStreamHeartbeatTest :
    DescribeSpec({
        describe("the event stream heartbeat") {
            it(
                "writes one heartbeat once a full heartbeat interval passes with no event, and none before"
            ) {
                val served =
                    serveUntilPoll(EventDispatcher(FakeTable().repository), null, closeAtPoll = 2)

                withoutPlatform(served.sent) shouldContainExactly listOf(HEARTBEAT)
                served.queue.waits shouldContainExactly
                    listOf(HEARTBEAT_INTERVAL, HEARTBEAT_INTERVAL)
            }

            it(
                "writes the next heartbeat one interval after the last while the stream stays idle"
            ) {
                val served =
                    serveUntilPoll(EventDispatcher(FakeTable().repository), null, closeAtPoll = 3)

                withoutPlatform(served.sent) shouldContainExactly listOf(HEARTBEAT, HEARTBEAT)
                served.queue.waits shouldContainExactly List(3) { HEARTBEAT_INTERVAL }
            }

            it("writes the heartbeat as a comment line, with no id, no event name and no data") {
                val served =
                    serveUntilPoll(EventDispatcher(FakeTable().repository), null, closeAtPoll = 2)

                withoutPlatform(served.sent).single().lines().filter {
                    it.isNotEmpty()
                } shouldContainExactly listOf(": heartbeat")
            }

            it(
                "restarts the interval at each event, so a busy stream writes no heartbeat while events keep coming"
            ) {
                val table = FakeTable()
                val dispatcher = EventDispatcher(table.repository)

                val served =
                    serveUntilPoll(dispatcher, lastEventId = 0L, closeAtPoll = 10) { pollNumber ->
                        table.add(pollNumber.toLong())
                        dispatcher.onEvent(pollNumber.toLong())
                    }

                served.sent.any { it == HEARTBEAT } shouldBe false
                served.queue.waits.distinct() shouldContainExactly listOf(HEARTBEAT_INTERVAL)
            }

            it("writes a heartbeat one full interval after the last event, not one poll after it") {
                val table = FakeTable()
                val dispatcher = EventDispatcher(table.repository)

                val served =
                    serveUntilPoll(dispatcher, lastEventId = 0L, closeAtPoll = 4) { pollNumber ->
                        if (pollNumber == 2) {
                            table.add(1L)
                            dispatcher.onEvent(1L)
                        }
                    }

                withoutPlatform(served.sent) shouldContainExactly
                    listOf(HEARTBEAT, tickFrame(1L), HEARTBEAT)
                served.queue.waits shouldContainExactly List(4) { HEARTBEAT_INTERVAL }
            }

            it("ends the stream when a write fails, and takes no event after that") {
                val table = FakeTable((1L..3L).toList())
                val dispatcher = EventDispatcher(table.repository)
                val queue = FakeFrames()
                val subscription = dispatcher.subscribe(0L, queue)
                val failure = IOException("the client has gone")

                val thrown =
                    shouldThrow<IOException> {
                        EventStream(subscription, HEARTBEAT_INTERVAL, testPlatformFrame(seq = 3L))
                            .serve { frame ->
                                if (!isPlatformFrame(frame)) throw failure
                            }
                    }

                thrown shouldBe failure
                subscription.closed shouldBe true
                val putsAfterFailure = queue.puts.size
                table.add(4L)
                dispatcher.onEvent(4L)
                queue.puts.size shouldBe putsAfterFailure
            }
        }
    })

package dev.kore.bff.events

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe

class EventDispatcherTest :
    DescribeSpec({
        describe("the event dispatcher") {
            it("sends two dispatchers over one table the same events in the same order") {
                val table = FakeTable()
                val first = EventDispatcher(table.repository)
                val second = EventDispatcher(table.repository)
                val firstFrames = FakeFrames()
                val secondFrames = FakeFrames()
                first.subscribe(0L, firstFrames)
                second.subscribe(0L, secondFrames)
                (1L..3L).forEach { table.add(it) }

                first.onEvent(1L)
                first.onEvent(2L)
                first.onEvent(3L)
                second.onEvent(3L)

                val expected = listOf(tickFrame(1L), tickFrame(2L), tickFrame(3L))
                firstFrames.puts shouldContainExactly expected
                secondFrames.puts shouldContainExactly expected
            }

            it("sends every open stream the new events") {
                val table = FakeTable()
                val dispatcher = EventDispatcher(table.repository)
                val first = FakeFrames()
                val second = FakeFrames()
                dispatcher.subscribe(0L, first)
                dispatcher.subscribe(0L, second)
                table.add(1L)

                dispatcher.onEvent(1L)

                first.puts shouldContainExactly listOf(tickFrame(1L))
                second.puts shouldContainExactly listOf(tickFrame(1L))
            }

            it("sends an event once, even when a notification for it repeats") {
                val table = FakeTable()
                val dispatcher = EventDispatcher(table.repository)
                val frames = FakeFrames()
                dispatcher.subscribe(0L, frames)
                table.add(1L)

                dispatcher.onEvent(1L)
                dispatcher.onEvent(1L)
                dispatcher.onReconnect()

                frames.puts shouldContainExactly listOf(tickFrame(1L))
            }

            it("sends a closed stream nothing more") {
                val table = FakeTable()
                val dispatcher = EventDispatcher(table.repository)
                val frames = FakeFrames()
                val subscription = dispatcher.subscribe(0L, frames)
                table.add(1L)
                dispatcher.onEvent(1L)
                subscription.close()
                val putsAtClose = frames.puts.toList()

                table.add(2L)
                dispatcher.onEvent(2L)

                frames.puts shouldBe putsAtClose
            }

            it(
                "reads from the last seq it sent, so a repeated notification with no new rows sends nothing"
            ) {
                val table = FakeTable()
                val dispatcher = EventDispatcher(table.repository)
                val frames = FakeFrames()
                dispatcher.subscribe(0L, frames)
                (1L..3L).forEach { table.add(it) }

                dispatcher.onEvent(3L)
                dispatcher.onEvent(3L)

                table.reads.last() shouldBe 3L
                frames.puts shouldContainExactly listOf(tickFrame(1L), tickFrame(2L), tickFrame(3L))
            }

            it("starts a stream with no Last-Event-ID after the newest event, not at the first") {
                val table = FakeTable((1L..3L).toList())
                val dispatcher = EventDispatcher(table.repository)
                val frames = FakeFrames()
                dispatcher.subscribe(null, frames)
                table.add(4L)

                dispatcher.onEvent(4L)

                frames.puts shouldContainExactly listOf(tickFrame(4L))
            }

            it("catches up on the events it missed when the listener reconnects") {
                val table = FakeTable()
                val dispatcher = EventDispatcher(table.repository)
                val frames = FakeFrames()
                dispatcher.subscribe(0L, frames)
                table.add(1L)
                table.add(2L)

                dispatcher.onReconnect()

                frames.puts shouldContainExactly listOf(tickFrame(1L), tickFrame(2L))
            }
        }
    })

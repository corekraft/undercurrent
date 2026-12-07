package dev.kore.bff.events

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import java.io.IOException
import java.time.Duration
import java.time.Instant
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.times
import org.mockito.Mockito.verify

private val POLL_INTERVAL: Duration = Duration.ofSeconds(1)

private const val HEARTBEAT: String = ": heartbeat\n\n"

private fun eventFrames(frames: List<String>): List<String> = frames.filter { it != HEARTBEAT }

private class HeldEvents(seqs: List<Long> = emptyList()) {
    private val events = mutableListOf<Event>()
    val repository: EventRepository = mock(EventRepository::class.java)

    init {
        seqs.forEach { add(it) }
        given(repository.readAfter(anyLong())).willAnswer { call ->
            val after: Long = call.getArgument(0)
            events.filter { it.seq > after }
        }
        given(repository.maxSeq()).willAnswer { events.maxOfOrNull { event -> event.seq } ?: 0L }
    }

    fun add(seq: Long) {
        events += Event(seq, "tick", """{"n": $seq}""", Instant.EPOCH)
    }
}

private class FakeClock(private val onWait: (waitNumber: Int) -> Unit = {}) : StreamClock {
    val waits = mutableListOf<Duration>()

    override fun sleep(duration: Duration) {
        waits += duration
        onWait(waits.size)
    }
}

private fun idLine(frame: String): String = frame.substringBefore("\n")

private fun expectedFrame(seq: Long): String =
    listOf("id: $seq", "event: tick", """data: {"n": $seq}""", "", "").joinToString("\n")

private val ONE_PASS: (FakeClock) -> () -> Boolean = { clock -> { clock.waits.size < 1 } }

class EventStreamTest :
    DescribeSpec({
        describe("the event stream replay") {
            it("sends the events above Last-Event-ID 5, as 6, 7 and 8, and none at or below 5") {
                val held = HeldEvents((1L..8L).toList())
                val clock = FakeClock()
                val sent = mutableListOf<String>()

                EventStream(held.repository, POLL_INTERVAL, clock).serve(
                    lastEventId = 5L,
                    isOpen = ONE_PASS(clock),
                ) {
                    sent += it
                }

                sent.map(::idLine) shouldContainExactly listOf("id: 6", "id: 7", "id: 8")
            }

            it("sends no replay when no Last-Event-ID is given, and starts at the next new event") {
                val held = HeldEvents((1L..8L).toList())
                val sent = mutableListOf<String>()
                var sentBeforeFirstWaitEnded = -1
                val clock = FakeClock { waitNumber ->
                    when (waitNumber) {
                        1 -> {
                            sentBeforeFirstWaitEnded = eventFrames(sent).size
                            held.add(9L)
                        }
                    }
                }

                EventStream(held.repository, POLL_INTERVAL, clock).serve(
                    lastEventId = null,
                    isOpen = { clock.waits.size < 2 },
                ) {
                    sent += it
                }

                sentBeforeFirstWaitEnded shouldBe 0
                eventFrames(sent).map(::idLine) shouldContainExactly listOf("id: 9")
            }

            it(
                "sends an event appended during one wait before the next wait, one poll interval later"
            ) {
                val held = HeldEvents((1L..8L).toList())
                val sent = mutableListOf<String>()
                var sentBeforeSecondWait: List<String> = emptyList()
                val clock = FakeClock { waitNumber ->
                    when (waitNumber) {
                        1 -> held.add(9L)
                        2 -> sentBeforeSecondWait = eventFrames(sent)
                    }
                }

                EventStream(held.repository, POLL_INTERVAL, clock).serve(
                    lastEventId = 8L,
                    isOpen = { clock.waits.size < 2 },
                ) {
                    sent += it
                }

                clock.waits shouldContainExactly listOf(POLL_INTERVAL, POLL_INTERVAL)
                sentBeforeSecondWait.map(::idLine) shouldContainExactly listOf("id: 9")
            }

            it(
                "starts each event with an id line that holds its seq, then its event name and its data"
            ) {
                val held = HeldEvents((1L..3L).toList())
                val clock = FakeClock()
                val sent = mutableListOf<String>()

                EventStream(held.repository, POLL_INTERVAL, clock).serve(
                    lastEventId = 0L,
                    isOpen = ONE_PASS(clock),
                ) {
                    sent += it
                }

                sent shouldContainExactly
                    listOf(
                        expectedFrame(1),
                        expectedFrame(2),
                        expectedFrame(3),
                    )
            }

            it("reads the table no more once the stream is no longer open") {
                val held = HeldEvents((1L..3L).toList())

                EventStream(held.repository, POLL_INTERVAL, FakeClock()).serve(
                    lastEventId = null,
                    isOpen = { false },
                ) {}

                verify(held.repository, never()).readAfter(anyLong())
            }
        }

        describe("the event stream on a poll with no event") {
            it("writes a comment line, with no id, event or data, at each such poll") {
                val held = HeldEvents()
                val clock = FakeClock()
                val sent = mutableListOf<String>()

                EventStream(held.repository, POLL_INTERVAL, clock).serve(
                    lastEventId = 0L,
                    isOpen = { clock.waits.size < 2 },
                ) {
                    sent += it
                }

                sent shouldContainExactly listOf(HEARTBEAT, HEARTBEAT)
                sent
                    .flatMap { it.lines() }
                    .filter { it.isNotEmpty() }
                    .forEach { line ->
                        line.startsWith(":") shouldBe true
                    }
            }

            it("ends the stream when the write fails, and reads the table no more") {
                val held = HeldEvents((1L..3L).toList())
                val clock = FakeClock()
                val failure = IOException("the client has gone")

                val thrown =
                    shouldThrow<IOException> {
                        EventStream(held.repository, POLL_INTERVAL, clock).serve(
                            lastEventId = 3L,
                            isOpen = { clock.waits.size < 5 },
                        ) {
                            throw failure
                        }
                    }

                thrown shouldBe failure
                clock.waits.shouldBeEmpty()
                verify(held.repository, times(1)).readAfter(anyLong())
            }
        }
    })

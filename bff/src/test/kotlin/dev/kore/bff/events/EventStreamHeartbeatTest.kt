package dev.kore.bff.events

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import java.io.IOException
import java.time.Duration
import java.time.Instant
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock
import org.mockito.Mockito.times
import org.mockito.Mockito.verify

private val POLL_INTERVAL: Duration = Duration.ofSeconds(1)

private val HEARTBEAT_INTERVAL: Duration = Duration.ofSeconds(15)

private const val HEARTBEAT: String = ": heartbeat\n\n"

private class HeartbeatEvents(seqs: List<Long> = emptyList()) {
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

private class FakeScheduler(private val onWait: (waitNumber: Int) -> Unit = {}) : StreamClock {
    val waits = mutableListOf<Duration>()

    override fun sleep(duration: Duration) {
        waits += duration
        onWait(waits.size)
    }
}

private class Recorder(private val scheduler: FakeScheduler) {
    val frames = mutableListOf<String>()
    val writtenAfterWait = mutableListOf<Int>()

    fun record(frame: String) {
        frames += frame
        writtenAfterWait += scheduler.waits.size
    }
}

class EventStreamHeartbeatTest :
    DescribeSpec({
        describe("the event stream heartbeat") {
            it(
                "writes one heartbeat once a full heartbeat interval passes with no event, and none before"
            ) {
                val held = HeartbeatEvents()
                val clock = FakeScheduler()
                val writes = Recorder(clock)

                EventStream(held.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 0L,
                    isOpen = { clock.waits.size < 15 },
                ) {
                    writes.record(it)
                }

                writes.frames shouldContainExactly listOf(HEARTBEAT)
                writes.writtenAfterWait shouldContainExactly listOf(15)
            }

            it(
                "writes the next heartbeat one interval after the last while the stream stays idle"
            ) {
                val held = HeartbeatEvents()
                val clock = FakeScheduler()
                val writes = Recorder(clock)

                EventStream(held.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 0L,
                    isOpen = { clock.waits.size < 30 },
                ) {
                    writes.record(it)
                }

                writes.frames shouldContainExactly listOf(HEARTBEAT, HEARTBEAT)
                writes.writtenAfterWait shouldContainExactly listOf(15, 30)
            }

            it("writes the heartbeat as a comment line, with no id, no event name and no data") {
                val held = HeartbeatEvents()
                val clock = FakeScheduler()
                val writes = Recorder(clock)

                EventStream(held.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 0L,
                    isOpen = { clock.waits.size < 15 },
                ) {
                    writes.record(it)
                }

                writes.frames.single().lines().filter { it.isNotEmpty() } shouldContainExactly
                    listOf(": heartbeat")
            }

            it(
                "restarts the interval at each event, so a busy stream writes no heartbeat while events keep coming"
            ) {
                val eventsHeld = HeartbeatEvents()
                val busy = FakeScheduler { waitNumber -> eventsHeld.add(waitNumber.toLong()) }
                val writes = Recorder(busy)

                EventStream(eventsHeld.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, busy).serve(
                    lastEventId = 0L,
                    isOpen = { busy.waits.size < 29 },
                ) {
                    writes.record(it)
                }

                writes.frames.any { it == HEARTBEAT } shouldBe false
            }

            it("writes a heartbeat one full interval after the last event, not one poll after it") {
                val held = HeartbeatEvents()
                val clock = FakeScheduler { waitNumber -> if (waitNumber == 3) held.add(1L) }
                val writes = Recorder(clock)

                EventStream(held.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 0L,
                    isOpen = { clock.waits.size < 20 },
                ) {
                    writes.record(it)
                }

                writes.frames shouldContainExactly
                    listOf(
                        frameOf(Event(1L, "tick", """{"n": 1}""", Instant.EPOCH)),
                        HEARTBEAT,
                    )
                writes.writtenAfterWait shouldContainExactly listOf(3, 18)
            }

            it(
                "writes a heartbeat within one heartbeat interval even when the poll interval is longer"
            ) {
                val held = HeartbeatEvents()
                val clock = FakeScheduler()
                val writes = Recorder(clock)

                EventStream(
                        held.repository,
                        POLL_INTERVAL,
                        Duration.ofMillis(250),
                        clock,
                    )
                    .serve(
                        lastEventId = 0L,
                        isOpen = { clock.waits.size < 4 },
                    ) {
                        writes.record(it)
                    }

                clock.waits shouldContainExactly
                    listOf(
                        Duration.ofMillis(250),
                        Duration.ofMillis(250),
                        Duration.ofMillis(250),
                        Duration.ofMillis(250),
                    )
                writes.frames shouldContainExactly List(4) { HEARTBEAT }
            }

            it("ends the stream when a heartbeat write fails, and reads the table no more") {
                val held = HeartbeatEvents((1L..3L).toList())
                val clock = FakeScheduler()
                val failure = IOException("the client has gone")

                val thrown =
                    shouldThrow<IOException> {
                        EventStream(held.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock)
                            .serve(
                                lastEventId = 3L,
                                isOpen = { clock.waits.size < 100 },
                            ) {
                                throw failure
                            }
                    }

                thrown shouldBe failure
                clock.waits.size shouldBe 15
                verify(held.repository, times(15)).readAfter(anyLong())
            }
        }
    })

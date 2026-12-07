package dev.kore.bff.events

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import java.time.Duration
import java.time.Instant
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock

private val POLL_INTERVAL: Duration = Duration.ofSeconds(1)

private val HEARTBEAT_INTERVAL: Duration = Duration.ofSeconds(15)

private const val HEARTBEAT: String = ": heartbeat\n\n"

private fun resetFrame(seq: Long): String =
    listOf("event: reset", """data: {"seq": $seq}""", "", "").joinToString("\n")

private class KeptEvents(seqs: List<Long>) {
    private val events = mutableListOf<Event>()
    val repository: EventRepository = mock(EventRepository::class.java)

    init {
        seqs.forEach { add(it) }
        given(repository.readAfter(anyLong())).willAnswer { call ->
            val after: Long = call.getArgument(0)
            events.filter { it.seq > after }
        }
        given(repository.maxSeq()).willAnswer { events.maxOfOrNull { event -> event.seq } ?: 0L }
        given(repository.oldestSeq()).willAnswer { events.minOfOrNull { event -> event.seq } }
    }

    fun add(seq: Long) {
        events += Event(seq, "tick", """{"n": $seq}""", Instant.EPOCH)
    }
}

private class ResetTestClock(private val onWait: (waitNumber: Int) -> Unit = {}) : StreamClock {
    val waits = mutableListOf<Duration>()

    override fun sleep(duration: Duration) {
        waits += duration
        onWait(waits.size)
    }
}

private fun eventFrames(frames: List<String>): List<String> = frames.filter { it != HEARTBEAT }

private fun expectedFrame(seq: Long): String =
    listOf("id: $seq", "event: tick", """data: {"n": $seq}""", "", "").joinToString("\n")

private val ONE_PASS: (ResetTestClock) -> () -> Boolean = { clock -> { clock.waits.size < 1 } }

class EventStreamResetTest :
    DescribeSpec({
        describe("the event stream when Last-Event-ID is older than the kept events") {
            it(
                "sends one reset with the newest kept seq and no replay below the oldest kept id minus 1"
            ) {
                val kept = KeptEvents((100L..102L).toList())
                val clock = ResetTestClock()
                val sent = mutableListOf<String>()

                EventStream(kept.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 50L,
                    isOpen = ONE_PASS(clock),
                ) {
                    sent += it
                }

                sent shouldContainExactly listOf(resetFrame(102L))
            }

            it("writes the reset with no id line and the newest kept seq as data, the cursor") {
                val kept = KeptEvents((100L..102L).toList())
                val clock = ResetTestClock()
                val sent = mutableListOf<String>()

                EventStream(kept.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 50L,
                    isOpen = ONE_PASS(clock),
                ) {
                    sent += it
                }

                val reset = sent.filter { frame -> frame.contains("event: reset") }
                reset.size shouldBe 1
                reset.single().lines().none { line -> line.startsWith("id:") } shouldBe true
                reset.single() shouldBe resetFrame(102L)
            }

            it(
                "reads the newest seq before the reset, so an event written during it is still sent"
            ) {
                val kept = KeptEvents((100L..102L).toList())
                val clock = ResetTestClock()
                val sent = mutableListOf<String>()

                EventStream(kept.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 50L,
                    isOpen = ONE_PASS(clock),
                ) { frame ->
                    sent += frame
                    if (frame.startsWith("event: reset")) kept.add(103L)
                }

                eventFrames(sent) shouldContainExactly listOf(resetFrame(102L), expectedFrame(103L))
            }

            it("sends the events that appear after the reset, and none of the kept events") {
                val kept = KeptEvents((100L..102L).toList())
                val clock = ResetTestClock { waitNumber ->
                    if (waitNumber == 1) kept.add(103L)
                }
                val sent = mutableListOf<String>()

                EventStream(kept.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 50L,
                    isOpen = { clock.waits.size < 2 },
                ) {
                    sent += it
                }

                eventFrames(sent) shouldContainExactly listOf(resetFrame(102L), expectedFrame(103L))
            }

            it("replays from the oldest kept id and sends no reset when the id is one below it") {
                val kept = KeptEvents((100L..102L).toList())
                val clock = ResetTestClock()
                val sent = mutableListOf<String>()

                EventStream(kept.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 99L,
                    isOpen = ONE_PASS(clock),
                ) {
                    sent += it
                }

                sent shouldContainExactly
                    listOf(expectedFrame(100L), expectedFrame(101L), expectedFrame(102L))
            }

            it("sends no reset when the table is empty, because it has no oldest id") {
                val kept = KeptEvents(emptyList())
                val clock = ResetTestClock()
                val sent = mutableListOf<String>()

                EventStream(kept.repository, POLL_INTERVAL, HEARTBEAT_INTERVAL, clock).serve(
                    lastEventId = 50L,
                    isOpen = ONE_PASS(clock),
                ) {
                    sent += it
                }

                sent.shouldBeEmpty()
            }
        }
    })

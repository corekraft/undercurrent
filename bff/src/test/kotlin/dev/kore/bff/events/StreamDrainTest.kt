package dev.kore.bff.events

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.shouldBe
import java.time.Duration

private class FakeDrainClock(private val onPause: (Duration) -> Unit = {}) : DrainClock {
    private var now: Duration = Duration.ZERO
    val pauses = mutableListOf<Duration>()

    override fun elapsed(): Duration = now

    override fun pause(wait: Duration) {
        pauses += wait
        now += wait
        onPause(now)
    }
}

private class FakeStream(private val endsOnClose: Boolean = true) : DrainableStream {
    private var ended = false
    var closeCleanlyCalls = 0
    var forceCloseCalls = 0

    override val open: Boolean
        get() = !ended

    override fun closeCleanly() {
        closeCleanlyCalls += 1
        if (endsOnClose) ended = true
    }

    override fun forceClose() {
        forceCloseCalls += 1
        ended = true
    }
}

private fun drainWith(
    closeDelay: Duration,
    maxWait: Duration,
    clock: FakeDrainClock,
): StreamDrain = StreamDrain(DrainSettings(closeDelay, maxWait), clock)

class StreamDrainTest :
    DescribeSpec({
        describe("the stream drain") {
            it("keeps both open streams open until the close delay has passed") {
                val closeDelay = Duration.ofSeconds(2)
                val streams = listOf(FakeStream(), FakeStream())
                val openBeforeDelay = mutableListOf<Boolean>()
                val clock = FakeDrainClock { now ->
                    if (now < closeDelay) openBeforeDelay += streams.all { it.open }
                }
                val drain = drainWith(closeDelay, Duration.ofSeconds(30), clock)
                streams.forEach { drain.register(it) }

                drain.drain()

                openBeforeDelay.isNotEmpty() shouldBe true
                openBeforeDelay.all { it } shouldBe true
            }

            it(
                "closes both open streams cleanly once the close delay has passed, and forces neither"
            ) {
                val closeDelay = Duration.ofSeconds(2)
                val clock = FakeDrainClock()
                val drain = drainWith(closeDelay, Duration.ofSeconds(30), clock)
                val streams = listOf(FakeStream(), FakeStream())
                streams.forEach { drain.register(it) }

                drain.drain()

                streams.forEach { stream ->
                    stream.closeCleanlyCalls shouldBe 1
                    stream.forceCloseCalls shouldBe 0
                    stream.open shouldBe false
                }
                clock.elapsed() shouldBe closeDelay
            }

            it("ends at once, with no pause, when no stream is open") {
                val clock = FakeDrainClock()
                val drain = drainWith(Duration.ofSeconds(2), Duration.ofSeconds(30), clock)

                drain.drain()

                clock.pauses.shouldBeEmpty()
                clock.elapsed() shouldBe Duration.ZERO
            }

            it(
                "forces the close of a stream that ignores the close once the maximum wait has passed"
            ) {
                val maxWait = Duration.ofSeconds(30)
                val clock = FakeDrainClock()
                val drain = drainWith(Duration.ZERO, maxWait, clock)
                val stubborn = FakeStream(endsOnClose = false)
                drain.register(stubborn)

                drain.drain()

                stubborn.forceCloseCalls shouldBe 1
                stubborn.open shouldBe false
                clock.elapsed() shouldBe maxWait
            }

            it(
                "refuses a new stream once the drain has begun, so that no stream arrives after it"
            ) {
                val clock = FakeDrainClock()
                val drain = drainWith(Duration.ZERO, Duration.ofSeconds(30), clock)
                drain.drain()

                val late = FakeStream()

                drain.register(late) shouldBe false
                late.closeCleanlyCalls shouldBe 0
                late.forceCloseCalls shouldBe 0
                clock.pauses.shouldBeEmpty()
            }
        }
    })

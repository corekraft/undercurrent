package dev.kore.bff.events

import dev.kore.bff.platform.PlatformFacts
import java.time.Duration
import java.time.Instant
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock

internal val HEARTBEAT_INTERVAL: Duration = Duration.ofSeconds(15)

internal const val HEARTBEAT: String = ": heartbeat\n\n"

internal class FakeTable(seqs: List<Long> = emptyList()) {
    private val rows = mutableListOf<Event>()
    val repository: EventRepository = mock(EventRepository::class.java)
    val reads = mutableListOf<Long>()

    init {
        seqs.forEach { add(it) }
        given(repository.readAfter(anyLong())).willAnswer { call ->
            val after: Long = call.getArgument(0)
            reads += after
            rows.filter { it.seq > after }
        }
        given(repository.maxSeq()).willAnswer { rows.maxOfOrNull { row -> row.seq } ?: 0L }
        given(repository.oldestSeq()).willAnswer { rows.minOfOrNull { row -> row.seq } }
    }

    fun add(seq: Long) {
        rows += Event(seq, "tick", """{"n": $seq}""", Instant.EPOCH)
    }
}

internal class FakeFrames(private val onPoll: (pollNumber: Int) -> Unit = {}) : FrameQueue {
    private val pending = ArrayDeque<String>()
    val puts = mutableListOf<String>()
    val waits = mutableListOf<Duration>()

    override fun put(frame: String) {
        puts += frame
        pending.addLast(frame)
    }

    override fun poll(wait: Duration): String? {
        waits += wait
        onPoll(waits.size)
        return pending.removeFirstOrNull()
    }
}

internal class ServedStream(
    val sent: List<String>,
    val queue: FakeFrames,
)

internal fun testPlatformFrame(seq: Long): String =
    platformFrameOf(PlatformFacts(pod = "pod-test", digest = "sha256:test"), seq)

internal fun isPlatformFrame(frame: String): Boolean = frame.startsWith("event: platform\n")

internal fun serveUntilPoll(
    dispatcher: EventDispatcher,
    lastEventId: Long?,
    closeAtPoll: Int,
    heartbeat: Duration = HEARTBEAT_INTERVAL,
    onPoll: (pollNumber: Int) -> Unit = {},
): ServedStream {
    lateinit var subscription: Subscription
    val queue = FakeFrames { pollNumber ->
        onPoll(pollNumber)
        if (pollNumber == closeAtPoll) subscription.close()
    }
    subscription = dispatcher.subscribe(lastEventId, queue)
    val sent = mutableListOf<String>()
    EventStream(subscription, heartbeat, testPlatformFrame(dispatcher.newestSeq())).serve {
        sent += it
    }
    return ServedStream(sent, queue)
}

internal fun tickFrame(seq: Long): String =
    listOf("id: $seq", "event: tick", """data: {"n": $seq}""", "", "").joinToString("\n")

internal fun resetFrame(seq: Long): String =
    listOf("event: reset", """data: {"seq": $seq}""", "", "").joinToString("\n")

internal fun idLine(frame: String): String = frame.substringBefore("\n")

internal fun withoutPlatform(frames: List<String>): List<String> =
    frames.filterNot(::isPlatformFrame)

internal fun eventFrames(frames: List<String>): List<String> =
    withoutPlatform(frames).filter { it != HEARTBEAT }

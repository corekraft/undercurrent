package dev.kore.bff.events

import java.time.Duration
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private const val WAKE_FRAME: String = ""

interface FrameQueue {
    fun put(frame: String)

    fun poll(wait: Duration): String?
}

class BlockingFrameQueue : FrameQueue {
    private val frames = LinkedBlockingQueue<String>()

    override fun put(frame: String) {
        frames.put(frame)
    }

    override fun poll(wait: Duration): String? = frames.poll(wait.toMillis(), TimeUnit.MILLISECONDS)
}

class EventDispatcher(private val repository: EventRepository) : EventHandler {
    private val lock = Any()
    private val subscriptions = mutableListOf<Subscription>()
    private var cursor: Long = repository.maxSeq()

    override fun onEvent(seq: Long) {
        fanOut()
    }

    override fun onReconnect() {
        fanOut()
    }

    fun subscribe(
        lastEventId: Long?,
        frames: FrameQueue = BlockingFrameQueue(),
    ): Subscription = synchronized(lock) { open(lastEventId, frames).also { subscriptions += it } }

    fun newestSeq(): Long = repository.maxSeq()

    private fun open(
        lastEventId: Long?,
        frames: FrameQueue,
    ): Subscription =
        when {
            lastEventId == null -> {
                Subscription(frames, repository.maxSeq(), ::unsubscribe)
            }

            isBehindTrimPoint(lastEventId) -> {
                val newest = repository.maxSeq()
                Subscription(frames, newest, ::unsubscribe).also {
                    it.offerFrame(resetFrameOf(newest))
                }
            }

            else -> {
                Subscription(frames, lastEventId, ::unsubscribe).also { subscription ->
                    repository.readAfter(lastEventId).forEach { subscription.offer(it) }
                }
            }
        }

    private fun fanOut() {
        synchronized(lock) {
            repository.readAfter(cursor).forEach { event ->
                subscriptions.forEach { it.offer(event) }
                cursor = event.seq
            }
        }
    }

    private fun unsubscribe(subscription: Subscription) {
        synchronized(lock) { subscriptions -= subscription }
    }

    private fun isBehindTrimPoint(lastEventId: Long): Boolean {
        val runStart = repository.firstSeqOfNewestRun() ?: return false
        return lastEventId < runStart - 1
    }
}

class Subscription
internal constructor(
    private val frames: FrameQueue,
    private var position: Long,
    private val onClose: (Subscription) -> Unit,
) : AutoCloseable {
    private val ended = AtomicBoolean(false)

    val closed: Boolean
        get() = ended.get()

    fun next(wait: Duration): String? = frames.poll(wait)

    override fun close() {
        if (ended.compareAndSet(false, true)) {
            onClose(this)
            frames.put(WAKE_FRAME)
        }
    }

    internal fun offer(event: Event) {
        if (event.seq > position) {
            frames.put(frameOf(event))
            position = event.seq
        }
    }

    internal fun offerFrame(frame: String) {
        frames.put(frame)
    }
}

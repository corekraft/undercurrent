package dev.kore.bff.events

import java.time.Duration
import java.util.concurrent.TimeUnit
import org.springframework.boot.availability.AvailabilityChangeEvent
import org.springframework.boot.availability.ReadinessState
import org.springframework.context.ApplicationEventPublisher
import org.springframework.context.SmartLifecycle
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Conditional
import org.springframework.context.annotation.Configuration

private val drainPollInterval: Duration = Duration.ofMillis(100)

interface DrainableStream {
    val open: Boolean

    fun closeCleanly()

    fun forceClose()
}

interface DrainClock {
    fun elapsed(): Duration

    fun pause(wait: Duration)
}

class SystemDrainClock : DrainClock {
    private val started = System.nanoTime()

    override fun elapsed(): Duration = Duration.ofNanos(System.nanoTime() - started)

    override fun pause(wait: Duration) {
        TimeUnit.NANOSECONDS.sleep(wait.toNanos())
    }
}

class StreamsDraining :
    RuntimeException(
        "the app is shutting down and takes no new event stream; reconnect to another pod with Last-Event-ID"
    )

class StreamDrain(
    private val settings: DrainSettings,
    private val clock: DrainClock,
) {
    private val lock = Any()
    private val streams = mutableListOf<DrainableStream>()
    private var draining = false

    fun register(stream: DrainableStream): Boolean =
        synchronized(lock) {
            if (draining) return false
            streams += stream
            true
        }

    fun drain() {
        synchronized(lock) { draining = true }
        val started = clock.elapsed()
        pauseWhileOpen(until = minOf(settings.closeDelay, settings.maxWait), started = started)
        openStreams().forEach { it.closeCleanly() }
        pauseWhileOpen(until = settings.maxWait, started = started)
        openStreams().forEach { it.forceClose() }
    }

    private fun pauseWhileOpen(
        until: Duration,
        started: Duration,
    ) {
        while (openStreams().isNotEmpty() && clock.elapsed() - started < until) {
            clock.pause(minOf(drainPollInterval, until - (clock.elapsed() - started)))
        }
    }

    private fun openStreams(): List<DrainableStream> =
        synchronized(lock) {
            streams.removeAll { !it.open }
            streams.toList()
        }
}

class StreamDrainLifecycle(
    private val drain: StreamDrain,
    private val publisher: ApplicationEventPublisher,
) : SmartLifecycle {
    @Volatile private var running = false

    override fun start() {
        running = true
    }

    override fun stop() {
        shutDown()
    }

    override fun stop(callback: Runnable) {
        try {
            shutDown()
        } finally {
            callback.run()
        }
    }

    override fun isRunning(): Boolean = running

    override fun getPhase(): Int = Int.MAX_VALUE

    private fun shutDown() {
        running = false
        AvailabilityChangeEvent.publish(publisher, this, ReadinessState.REFUSING_TRAFFIC)
        drain.drain()
    }
}

@Configuration(proxyBeanMethods = false)
@Conditional(EventDatabaseCondition::class)
class StreamDrainConfiguration {
    @Bean
    fun streamDrain(settings: DrainSettings): StreamDrain =
        StreamDrain(settings, SystemDrainClock())

    @Bean
    fun streamDrainLifecycle(
        drain: StreamDrain,
        publisher: ApplicationEventPublisher,
    ): StreamDrainLifecycle = StreamDrainLifecycle(drain, publisher)
}

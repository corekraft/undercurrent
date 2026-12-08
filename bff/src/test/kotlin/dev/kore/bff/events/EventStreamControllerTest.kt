package dev.kore.bff.events

import dev.kore.bff.platform.PlatformFacts
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import jakarta.servlet.AsyncEvent
import java.io.IOException
import java.time.Duration
import java.util.concurrent.atomic.AtomicInteger
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.BDDMockito.given
import org.mockito.Mockito.mock
import org.springframework.mock.web.MockAsyncContext
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.MvcResult
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.request
import org.springframework.test.web.servlet.setup.MockMvcBuilders

private const val EVENTS_PATH = "/api/events"

private const val THREAD_END_TIMEOUT_MS = 5000L

private fun eventStreamThreads(): Set<Thread> =
    Thread.getAllStackTraces().keys.filter { it.name == "event-stream" }.toSet()

private class IdleEventStream {
    val reads = AtomicInteger()
    private val mockMvc: MockMvc

    init {
        val repository: EventRepository = mock(EventRepository::class.java)
        given(repository.readAfter(anyLong())).willAnswer {
            reads.incrementAndGet()
            emptyList<Event>()
        }
        given(repository.maxSeq()).willAnswer {
            reads.incrementAndGet()
            0L
        }
        val heartbeat = HeartbeatSettings(Duration.ofHours(1))
        mockMvc =
            MockMvcBuilders.standaloneSetup(
                    EventStreamController(
                        EventDispatcher(repository),
                        heartbeat,
                        PlatformFacts(pod = "pod-test", digest = "sha256:test"),
                        StreamDrain(
                            DrainSettings(Duration.ZERO, Duration.ofSeconds(30)),
                            SystemDrainClock(),
                        ),
                    )
                )
                .build()
    }

    fun open(): MvcResult =
        mockMvc.perform(get(EVENTS_PATH)).andExpect(request().asyncStarted()).andReturn()
}

class EventStreamControllerTest :
    DescribeSpec({
        describe("the event stream on an idle connection whose response ends") {
            it(
                "ends its thread once the response completes, and reads the table no more after that"
            ) {
                val idle = IdleEventStream()
                val threadsBefore = eventStreamThreads()
                val result = idle.open()
                val stream = (eventStreamThreads() - threadsBefore).single()

                val async = result.request.asyncContext as MockAsyncContext
                async.complete()
                val readsAfterCompletion = idle.reads.get()

                stream.join(THREAD_END_TIMEOUT_MS)
                stream.isAlive shouldBe false
                idle.reads.get() shouldBe readsAfterCompletion
            }

            it("ends its thread once the response errors, and reads the table no more after that") {
                val idle = IdleEventStream()
                val threadsBefore = eventStreamThreads()
                val result = idle.open()
                val stream = (eventStreamThreads() - threadsBefore).single()

                val async = result.request.asyncContext as MockAsyncContext
                val failure = IOException("the response failed")
                async.listeners.forEach { listener ->
                    listener.onError(AsyncEvent(async, async.request, async.response, failure))
                }
                val readsAfterError = idle.reads.get()

                stream.join(THREAD_END_TIMEOUT_MS)
                stream.isAlive shouldBe false
                idle.reads.get() shouldBe readsAfterError
            }
        }
    })

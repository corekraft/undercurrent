package dev.kore.bff.events

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.comparables.shouldBeLessThanOrEqualTo
import io.kotest.matchers.shouldBe
import jakarta.servlet.AsyncEvent
import java.io.IOException
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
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
    private val firstRead = CountDownLatch(1)
    private val mockMvc: MockMvc

    init {
        val repository: EventRepository = mock(EventRepository::class.java)
        given(repository.readAfter(anyLong())).willAnswer {
            reads.incrementAndGet()
            firstRead.countDown()
            emptyList<Event>()
        }
        given(repository.maxSeq()).willReturn(0L)
        val settings = EventSettings(retention = 10000L, pollInterval = Duration.ofMillis(1))
        val heartbeat = HeartbeatSettings(Duration.ofHours(1))
        mockMvc =
            MockMvcBuilders.standaloneSetup(EventStreamController(repository, settings, heartbeat))
                .build()
    }

    fun open(): MvcResult =
        mockMvc.perform(get(EVENTS_PATH)).andExpect(request().asyncStarted()).andReturn()

    fun awaitFirstRead(): Boolean = firstRead.await(5, TimeUnit.SECONDS)
}

class EventStreamControllerTest :
    DescribeSpec({
        describe("the event stream on an idle connection whose response ends") {
            it(
                "stops reading the table and ends its thread once the response completes, with no write failing"
            ) {
                val idle = IdleEventStream()
                val threadsBefore = eventStreamThreads()
                val result = idle.open()
                val stream = (eventStreamThreads() - threadsBefore).single()
                idle.awaitFirstRead() shouldBe true

                val async = result.request.asyncContext as MockAsyncContext
                async.complete()
                val readsAfterCompletion = idle.reads.get()

                stream.join(THREAD_END_TIMEOUT_MS)
                stream.isAlive shouldBe false
                idle.reads.get() shouldBeLessThanOrEqualTo readsAfterCompletion + 1
            }

            it(
                "stops reading the table and ends its thread once the response errors, with no write failing"
            ) {
                val idle = IdleEventStream()
                val threadsBefore = eventStreamThreads()
                val result = idle.open()
                val stream = (eventStreamThreads() - threadsBefore).single()
                idle.awaitFirstRead() shouldBe true

                val async = result.request.asyncContext as MockAsyncContext
                val failure = IOException("the response failed")
                async.listeners.forEach { listener ->
                    listener.onError(AsyncEvent(async, async.request, async.response, failure))
                }
                val readsAfterError = idle.reads.get()

                stream.join(THREAD_END_TIMEOUT_MS)
                stream.isAlive shouldBe false
                idle.reads.get() shouldBeLessThanOrEqualTo readsAfterError + 1
            }
        }
    })

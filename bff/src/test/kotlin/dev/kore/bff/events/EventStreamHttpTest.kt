package dev.kore.bff.events

import dev.kore.bff.PostgresForTests
import dev.kore.bff.port
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import java.time.Duration
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import org.springframework.context.ConfigurableApplicationContext

private data class Received(
    val id: String?,
    val type: String?,
    val data: String,
)

private val SLOW_POLL = arrayOf("events.poll-interval-ms=50")

private fun ConfigurableApplicationContext.eventsRequest(lastEventId: String?): Request {
    val request = Request.Builder().url("http://localhost:${port()}/api/events")
    if (lastEventId != null) request.header("Last-Event-ID", lastEventId)
    return request.build()
}

class EventStreamHttpTest :
    DescribeSpec({
        describe("the event stream over HTTP") {
            it(
                "sends each event above Last-Event-ID in seq order, each with its id, name and data"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray(), *SLOW_POLL)
                try {
                    val repository = context.getBean(EventRepository::class.java)
                    repeat(3) { repository.append("tick", """{"n": $it}""", 10) }

                    val client = OkHttpClient.Builder().readTimeout(Duration.ZERO).build()
                    val received = ConcurrentLinkedQueue<Received>()
                    val arrived = CountDownLatch(2)
                    val listener =
                        object : EventSourceListener() {
                            override fun onEvent(
                                eventSource: EventSource,
                                id: String?,
                                type: String?,
                                data: String,
                            ) {
                                received += Received(id, type, data)
                                arrived.countDown()
                            }
                        }
                    val source =
                        EventSources.createFactory(client)
                            .newEventSource(context.eventsRequest(lastEventId = "1"), listener)
                    try {
                        arrived.await(20, TimeUnit.SECONDS)
                    } finally {
                        source.cancel()
                    }

                    received.toList() shouldContainExactly
                        listOf(
                            Received(id = "2", type = "tick", data = """{"n": 1}"""),
                            Received(id = "3", type = "tick", data = """{"n": 2}"""),
                        )
                } finally {
                    context.close()
                }
            }

            it("answers 400 naming the Last-Event-ID header when it is not a whole number") {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray(), *SLOW_POLL)
                try {
                    val client = OkHttpClient.Builder().readTimeout(Duration.ofSeconds(20)).build()

                    client.newCall(context.eventsRequest(lastEventId = "five")).execute().use {
                        response: Response ->
                        response.code shouldBe 400
                        response.body.string() shouldContain "Last-Event-ID"
                    }
                } finally {
                    context.close()
                }
            }
        }
    })

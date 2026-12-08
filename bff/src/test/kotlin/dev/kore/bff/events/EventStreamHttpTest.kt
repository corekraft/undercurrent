package dev.kore.bff.events

import dev.kore.bff.PostgresForTests
import dev.kore.bff.port
import dev.kore.bff.startApp
import io.kotest.assertions.throwables.shouldThrow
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

private val FAST_HEARTBEAT = arrayOf("events.heartbeat-interval-ms=100")

private val NO_HEARTBEAT_IN_TEST = arrayOf("events.heartbeat-interval-ms=3600000")

private fun ConfigurableApplicationContext.eventsRequest(lastEventId: String?): Request {
    val request = Request.Builder().url("http://localhost:${port()}/api/events")
    if (lastEventId != null) request.header("Last-Event-ID", lastEventId)
    return request.build()
}

private fun eventStreamThreads(): Set<Thread> =
    Thread.getAllStackTraces().keys.filter { it.name == "event-stream" }.toSet()

private fun awaitNewEventStreamThread(before: Set<Thread>) {
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
    while ((eventStreamThreads() - before).isEmpty()) {
        check(System.nanoTime() < deadline) { "the event stream did not open within 20 seconds" }
        Thread.sleep(50)
    }
}

class EventStreamHttpTest :
    DescribeSpec({
        describe("the event stream over HTTP") {
            it(
                "sends each event above Last-Event-ID in seq order, each with its id, name and data"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray())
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
                                if (type == "tick") {
                                    received += Received(id, type, data)
                                    arrived.countDown()
                                }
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

            it(
                "sends an event appended after the stream opens, through the listener, before any heartbeat"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray(), *NO_HEARTBEAT_IN_TEST)
                try {
                    awaitListening(database)
                    val client = OkHttpClient.Builder().readTimeout(Duration.ZERO).build()
                    val received = ConcurrentLinkedQueue<Received>()
                    val arrived = CountDownLatch(1)
                    val listener =
                        object : EventSourceListener() {
                            override fun onEvent(
                                eventSource: EventSource,
                                id: String?,
                                type: String?,
                                data: String,
                            ) {
                                if (type == "tick") {
                                    received += Received(id, type, data)
                                    arrived.countDown()
                                }
                            }
                        }
                    val threadsBefore = eventStreamThreads()
                    val source =
                        EventSources.createFactory(client)
                            .newEventSource(context.eventsRequest(lastEventId = null), listener)
                    try {
                        awaitNewEventStreamThread(threadsBefore)
                        context
                            .getBean(EventRepository::class.java)
                            .append("tick", """{"n": 7}""", 10)
                        arrived.await(20, TimeUnit.SECONDS) shouldBe true
                    } finally {
                        source.cancel()
                    }

                    received.toList() shouldContainExactly
                        listOf(Received(id = "1", type = "tick", data = """{"n": 7}"""))
                } finally {
                    context.close()
                }
            }

            it("sends one platform event with no id before the replay, over HTTP") {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray(), *NO_HEARTBEAT_IN_TEST)
                try {
                    context.getBean(EventRepository::class.java).append("tick", """{"n": 1}""", 10)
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
                            .newEventSource(context.eventsRequest(lastEventId = "0"), listener)
                    try {
                        arrived.await(20, TimeUnit.SECONDS) shouldBe true
                    } finally {
                        source.cancel()
                    }

                    val frames = received.toList()
                    frames.map { it.type } shouldContainExactly listOf("platform", "tick")
                    frames.first().id shouldBe null
                    frames.first().data shouldContain "\"digest\""
                    frames.first().data shouldContain "\"seq\": 1}"
                } finally {
                    context.close()
                }
            }

            it("answers 400 naming the Last-Event-ID header when it is not a whole number") {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray())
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

        describe("the event stream heartbeat over HTTP") {
            it(
                "writes a heartbeat comment line on an idle stream once the heartbeat interval passes"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray(), *FAST_HEARTBEAT)
                try {
                    val client = OkHttpClient.Builder().readTimeout(Duration.ofSeconds(20)).build()

                    client.newCall(context.eventsRequest(lastEventId = null)).execute().use {
                        response: Response ->
                        response.code shouldBe 200
                        generateSequence { response.body.source().readUtf8Line() }
                            .firstOrNull { line -> line == ": heartbeat" } shouldBe ": heartbeat"
                    }
                } finally {
                    context.close()
                }
            }

            it("ends the stream's thread once the client has left") {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray(), *FAST_HEARTBEAT)
                try {
                    val client = OkHttpClient.Builder().readTimeout(Duration.ofSeconds(20)).build()
                    val threadsBefore = eventStreamThreads()
                    val call = client.newCall(context.eventsRequest(lastEventId = null))
                    val response = call.execute()
                    generateSequence { response.body.source().readUtf8Line() }
                        .firstOrNull { line -> line == ": heartbeat" } shouldBe ": heartbeat"
                    val streamThreads = eventStreamThreads() - threadsBefore
                    streamThreads.size shouldBe 1

                    response.close()
                    call.cancel()

                    streamThreads.forEach { thread -> thread.join(TimeUnit.SECONDS.toMillis(10)) }
                    streamThreads.none { it.isAlive } shouldBe true
                } finally {
                    context.close()
                }
            }

            it(
                "refuses to start with an error that names events.heartbeat-interval-ms when it is 0"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val error =
                    shouldThrow<Exception> {
                        startApp(
                            *database.properties().toTypedArray(),
                            "events.heartbeat-interval-ms=0",
                        )
                    }
                generateSequence<Throwable>(error) { it.cause }
                    .joinToString("\n") { it.message.orEmpty() } shouldContain
                    "events.heartbeat-interval-ms"
            }
        }
    })

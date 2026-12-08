package dev.kore.bff.events

import dev.kore.bff.Application
import dev.kore.bff.PostgresForTests
import dev.kore.bff.get
import dev.kore.bff.port
import dev.kore.bff.startApp
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import java.io.IOException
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
import org.springframework.boot.builder.SpringApplicationBuilder
import org.springframework.context.ConfigurableApplicationContext

private val NO_HEARTBEAT_DURING_DRAIN = arrayOf("events.heartbeat-interval-ms=3600000")

private fun ConfigurableApplicationContext.streamRequest(): Request =
    Request.Builder().url("http://localhost:${port()}/api/events").build()

private fun ConfigurableApplicationContext.startShutdown() {
    getBean(StreamDrainLifecycle::class.java).stop {}
}

class StreamDrainHttpTest :
    DescribeSpec({
        describe("the stream drain over HTTP") {
            it(
                "fails the readiness check, then answers 503 to a new event stream, once the shutdown starts"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray())
                try {
                    val client = OkHttpClient.Builder().build()
                    context.get("/actuator/health/readiness").statusCode() shouldBe 200

                    context.startShutdown()

                    context.get("/actuator/health/readiness").statusCode() shouldBe 503
                    client.newCall(context.streamRequest()).execute().use { response: Response ->
                        response.code shouldBe 503
                        response.body.string() shouldContain "shutting down"
                    }
                } finally {
                    context.close()
                }
            }

            it(
                "ends an open event stream with a clean end when the shutdown closes it, so no client sees a failure"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val context =
                    startApp(*database.properties().toTypedArray(), *NO_HEARTBEAT_DURING_DRAIN)
                try {
                    val client = OkHttpClient.Builder().readTimeout(Duration.ZERO).build()
                    val platformArrived = CountDownLatch(1)
                    val ended = CountDownLatch(1)
                    val failures = ConcurrentLinkedQueue<Throwable>()
                    val listener =
                        object : EventSourceListener() {
                            override fun onEvent(
                                eventSource: EventSource,
                                id: String?,
                                type: String?,
                                data: String,
                            ) {
                                if (type == "platform") platformArrived.countDown()
                            }

                            override fun onClosed(eventSource: EventSource) {
                                ended.countDown()
                            }

                            override fun onFailure(
                                eventSource: EventSource,
                                t: Throwable?,
                                response: Response?,
                            ) {
                                failures += t ?: IOException("the stream failed without a cause")
                                ended.countDown()
                            }
                        }
                    val source =
                        EventSources.createFactory(client)
                            .newEventSource(context.streamRequest(), listener)
                    try {
                        platformArrived.await(20, TimeUnit.SECONDS) shouldBe true
                        context.startShutdown()
                        ended.await(20, TimeUnit.SECONDS) shouldBe true
                    } finally {
                        source.cancel()
                    }

                    failures.toList().shouldBeEmpty()
                } finally {
                    context.close()
                }
            }

            it(
                "refuses to start with an error that names drain.close-delay-seconds when it is -1"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val error =
                    shouldThrow<Exception> {
                        SpringApplicationBuilder(Application::class.java)
                            .properties(
                                "spring.jmx.enabled=false",
                                *database.properties().toTypedArray(),
                            )
                            .run("--server.port=0", "--drain.close-delay-seconds=-1")
                    }
                generateSequence<Throwable>(error) { it.cause }
                    .joinToString("\n") { it.message.orEmpty() } shouldContain
                    "drain.close-delay-seconds"
            }
        }
    })

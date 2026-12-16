package dev.kore.bff.cockpit

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.time.Instant
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import tools.jackson.databind.json.JsonMapper

internal data class Series(
    val namespace: String,
    val deployment: String,
    val value: String,
)

internal data class StubAnswer(
    val status: Int,
    val body: String,
    val delayMillis: Long = 0,
) {
    companion object {
        private val MAPPER = JsonMapper.builder().build()

        val NOT_FOUND = StubAnswer(404, "")
        val FAILED = StubAnswer(500, """{"status":"error","errorType":"internal","error":"down"}""")

        fun vector(
            at: Instant,
            series: List<Series>,
        ): StubAnswer {
            val result = series.map {
                mapOf(
                    "metric" to mapOf("namespace" to it.namespace, "deployment" to it.deployment),
                    "value" to listOf(at.epochSecond.toDouble(), it.value),
                )
            }
            val body =
                mapOf(
                    "status" to "success",
                    "data" to mapOf("resultType" to "vector", "result" to result),
                )
            return StubAnswer(200, MAPPER.writeValueAsString(body))
        }
    }
}

// A stub HTTP server that plays Prometheus. It records every request it gets and answers each
// query with the answer the test gives for that PromQL text, after the answer's delay.
internal class StubPrometheus(private val answer: (promql: String) -> StubAnswer) : AutoCloseable {
    private val requests = CopyOnWriteArrayList<String>()

    val queries: List<String>
        get() = requests.mapNotNull { queryOf(it) }

    val requestCount: Int
        get() = requests.size

    private val server: HttpServer =
        HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0).apply {
            createContext("/") { exchange -> handle(exchange) }
            executor = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
            start()
        }

    val url: String = "http://127.0.0.1:${server.address.port}"

    private fun handle(exchange: HttpExchange) {
        requests += exchange.requestURI.toString()
        val reply = queryOf(exchange.requestURI.toString())?.let(answer) ?: StubAnswer.NOT_FOUND
        if (reply.delayMillis > 0) Thread.sleep(reply.delayMillis)
        val bytes = reply.body.toByteArray(StandardCharsets.UTF_8)
        exchange.responseHeaders.add("Content-Type", "application/json")
        exchange.sendResponseHeaders(reply.status, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
        exchange.close()
    }

    override fun close() = server.stop(0)

    private companion object {
        fun queryOf(requestTarget: String): String? =
            requestTarget
                .substringAfter("?", missingDelimiterValue = "")
                .split("&")
                .firstOrNull { it.startsWith("query=") }
                ?.let { URLDecoder.decode(it.removePrefix("query="), StandardCharsets.UTF_8) }
    }
}

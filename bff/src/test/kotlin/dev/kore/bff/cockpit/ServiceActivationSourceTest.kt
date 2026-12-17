package dev.kore.bff.cockpit

import com.sun.net.httpserver.HttpServer
import dev.kore.bff.flags.FlagStates
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.shouldBe
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URI
import java.util.concurrent.CopyOnWriteArrayList

private const val APP = "undercurrent"
private const val FLAG = "cockpit-look-first-title"
private const val FLAG_ON = """{"undercurrent.cockpit-activation-source":true}"""

// The read answer is a byte-for-byte copy of kore's recorded contract, read at kore commit
// 0ba5aed2f: apps/flag-service/src/test/resources/contract/read-staged-flag.json.
private fun recordedReadAnswer(): String =
    ServiceActivationSourceTest::class
        .java
        .getResourceAsStream("/contract/read-staged-flag.json")!!
        .use {
            it.readBytes().decodeToString()
        }

// A stub HTTP server that plays the flag service. It records each request path and answers each
// request with the given status and body.
private class StubFlagService(
    private val status: Int,
    private val body: String,
) : AutoCloseable {
    private val server =
        HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)
    private val paths = CopyOnWriteArrayList<String>()

    val requestCount: Int
        get() = paths.size

    val requestedPaths: List<String>
        get() = paths.toList()

    val url: URI
        get() = URI.create("http://127.0.0.1:${server.address.port}")

    init {
        server.createContext("/") { exchange ->
            paths += exchange.requestURI.path
            val bytes = body.toByteArray(Charsets.UTF_8)
            exchange.responseHeaders.add("Content-Type", "application/json")
            exchange.sendResponseHeaders(status, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        server.start()
    }

    override fun close() {
        server.stop(0)
    }
}

private fun sourceFor(
    service: StubFlagService,
    state: String,
): ServiceActivationSource =
    ServiceActivationSource(
        states = FlagStates { state },
        baseUrl = service.url,
        app = APP,
        apiKey = "test-app-key",
    )

class ServiceActivationSourceTest :
    DescribeSpec({
        describe("the activation source that reads the flag service") {
            it("lists the stage of a staged flag from the recorded answer of the read call") {
                StubFlagService(200, recordedReadAnswer()).use { service ->
                    val stages = sourceFor(service, FLAG_ON).stages(listOf(FLAG))

                    stages shouldBe listOf(FlagStage(FLAG, 1))
                    service.requestedPaths shouldBe listOf("/api/v1/apps/$APP/flags/$FLAG")
                }
            }

            it("makes no call to the flag service while the activation source flag is off") {
                StubFlagService(200, recordedReadAnswer()).use { service ->
                    val stages = sourceFor(service, """{}""").stages(listOf(FLAG))

                    stages.shouldBeEmpty()
                    service.requestCount shouldBe 0
                }
            }

            it("names the flag and the status when the flag service refuses the read call") {
                StubFlagService(404, """{"code":"NOT_FOUND"}""").use { service ->
                    val failure =
                        shouldThrow<IllegalStateException> {
                            sourceFor(service, FLAG_ON).stages(listOf(FLAG))
                        }

                    failure.message!!.contains(FLAG) shouldBe true
                    failure.message!!.contains("404") shouldBe true
                }
            }
        }
    })

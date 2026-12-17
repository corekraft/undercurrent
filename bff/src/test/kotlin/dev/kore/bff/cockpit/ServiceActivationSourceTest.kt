package dev.kore.bff.cockpit

import com.sun.net.httpserver.HttpServer
import dev.kore.bff.flags.FlagStates
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldHaveSize
import io.kotest.matchers.shouldBe
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList

private const val APP = "undercurrent"
private const val FLAG = "cockpit-look-first-title"
private const val FLAG_ON = """{"undercurrent.cockpit-activation-source":true}"""
private const val APP_KEY = "test-app-key-value"

// The read answer is a byte-for-byte copy of kore's recorded contract, read at kore commit
// 0ba5aed2f: apps/flag-service/src/test/resources/contract/read-staged-flag.json.
private fun recordedReadAnswer(): String =
    ServiceActivationSourceTest::class
        .java
        .getResourceAsStream("/contract/read-staged-flag.json")!!
        .use {
            it.readBytes().decodeToString()
        }

// A stub HTTP server that plays the flag service. It records each request path and its
// Authorization header, and answers each request with the given status and body.
private class StubFlagService(
    private val status: Int,
    private val body: String,
) : AutoCloseable {
    private val server =
        HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)
    private val paths = CopyOnWriteArrayList<String>()
    private val authorizations = CopyOnWriteArrayList<String>()

    val requestCount: Int
        get() = paths.size

    val requestedPaths: List<String>
        get() = paths.toList()

    val requestedAuthorizations: List<String>
        get() = authorizations.toList()

    val url: String
        get() = "http://127.0.0.1:${server.address.port}"

    init {
        server.createContext("/") { exchange ->
            paths += exchange.requestURI.path
            authorizations += exchange.requestHeaders.getFirst("Authorization").orEmpty()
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
    state: String,
    baseUrl: String?,
    key: String?,
    logged: MutableList<String>,
): ServiceActivationSource {
    val environment =
        listOfNotNull(
                baseUrl?.let { FLAG_SERVICE_BASE_URL_VARIABLE to it },
                key?.let { FLAG_SERVICE_APP_KEY_VARIABLE to it },
            )
            .toMap()
    return ServiceActivationSource(
        states = FlagStates { state },
        env = { environment[it] },
        log = { logged += it },
    )
}

class ServiceActivationSourceTest :
    DescribeSpec({
        describe("the activation source that reads the flag service") {
            it("lists the stage of a staged flag from the recorded answer of the read call") {
                val logged = mutableListOf<String>()
                StubFlagService(200, recordedReadAnswer()).use { service ->
                    val stages =
                        sourceFor(FLAG_ON, service.url, APP_KEY, logged).stages(listOf(FLAG))

                    stages shouldBe listOf(FlagStage(FLAG, 1))
                    service.requestedPaths shouldBe listOf("/api/v1/apps/$APP/flags/$FLAG")
                    service.requestedAuthorizations shouldBe listOf("Bearer $APP_KEY")
                    logged.shouldBeEmpty()
                }
            }

            it("makes no call to the flag service while the activation source flag is off") {
                val logged = mutableListOf<String>()
                StubFlagService(200, recordedReadAnswer()).use { service ->
                    val stages =
                        sourceFor("""{}""", service.url, APP_KEY, logged).stages(listOf(FLAG))

                    stages.shouldBeEmpty()
                    service.requestCount shouldBe 0
                    logged.shouldBeEmpty()
                }
            }

            it(
                "makes no call and logs one line without the key when the address variable is unset"
            ) {
                val logged = mutableListOf<String>()
                StubFlagService(200, recordedReadAnswer()).use { service ->
                    val stages = sourceFor(FLAG_ON, null, APP_KEY, logged).stages(listOf(FLAG))

                    stages.shouldBeEmpty()
                    service.requestCount shouldBe 0
                    logged shouldHaveSize 1
                    logged.single().contains(FLAG_SERVICE_BASE_URL_VARIABLE) shouldBe true
                    logged.single().contains(APP_KEY) shouldBe false
                }
            }

            it("makes no call and logs one line without the key when the key variable is blank") {
                val logged = mutableListOf<String>()
                StubFlagService(200, recordedReadAnswer()).use { service ->
                    val stages = sourceFor(FLAG_ON, service.url, "   ", logged).stages(listOf(FLAG))

                    stages.shouldBeEmpty()
                    service.requestCount shouldBe 0
                    logged shouldHaveSize 1
                    logged.single().contains(FLAG_SERVICE_APP_KEY_VARIABLE) shouldBe true
                }
            }

            it(
                "returns an empty list and logs one line without the key when the flag service refuses the read"
            ) {
                val logged = mutableListOf<String>()
                StubFlagService(401, """{"code":"ROLE_REFUSED"}""").use { service ->
                    val stages =
                        sourceFor(FLAG_ON, service.url, APP_KEY, logged).stages(listOf(FLAG))

                    stages.shouldBeEmpty()
                    logged shouldHaveSize 1
                    logged.single().contains(FLAG) shouldBe true
                    logged.single().contains("401") shouldBe true
                    logged.single().contains(APP_KEY) shouldBe false
                }
            }

            it(
                "returns an empty list and logs one line without the key when the flag service cannot be reached"
            ) {
                val logged = mutableListOf<String>()
                val closed = StubFlagService(200, recordedReadAnswer()).also { it.close() }.url

                val stages = sourceFor(FLAG_ON, closed, APP_KEY, logged).stages(listOf(FLAG))

                stages.shouldBeEmpty()
                logged shouldHaveSize 1
                logged.single().contains(APP_KEY) shouldBe false
            }
        }
    })

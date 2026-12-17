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

private const val FLAG = "cockpit-look-first-title"
private const val FLAG_ON = """{"undercurrent.cockpit-activation-source":true}"""
private const val APP_KEY = "test-app-key-value"
private val OFF = listOf(FlagStage(FLAG, 0))

// The read answer is a byte-for-byte copy of kore's recorded answer of the read call, at kore
// commit 05e42bfef2. The README in the contract folder names the origin.
private fun recordedReadAnswer(): String =
    ServiceActivationSourceTest::class
        .java
        .getResourceAsStream("/contract/read-staged-flag.json")!!
        .use { it.readBytes().decodeToString() }

// A stub of the flag service. It records each request path and Authorization header.
internal class StubFlagService(
    status: Int = 200,
    body: String = recordedReadAnswer(),
) : AutoCloseable {
    private val server =
        HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)
    val paths = CopyOnWriteArrayList<String>()
    val authorizations = CopyOnWriteArrayList<String>()
    val url = "http://127.0.0.1:${server.address.port}"

    init {
        server.createContext("/") { exchange ->
            paths += exchange.requestURI.path
            authorizations += exchange.requestHeaders.getFirst("Authorization").orEmpty()
            val bytes = body.toByteArray()
            exchange.sendResponseHeaders(status, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        server.start()
    }

    override fun close() = server.stop(0)
}

internal fun envOf(
    baseUrl: String?,
    key: String?,
): Map<String, String> =
    listOfNotNull(
            baseUrl?.let { FLAG_SERVICE_BASE_URL_VARIABLE to it },
            key?.let { FLAG_SERVICE_APP_KEY_VARIABLE to it },
        )
        .toMap()

internal fun sourceFor(
    state: String,
    env: Map<String, String>,
    logged: MutableList<String>,
) =
    ServiceActivationSource(
        states = FlagStates { state },
        env = { env[it] },
        log = { logged += it },
    )

class ServiceActivationSourceTest :
    DescribeSpec({
        describe("the activation source that lists each flag from the flag service read call") {
            it("lists the stage of a staged flag from the recorded answer of the read call") {
                val logged = mutableListOf<String>()
                StubFlagService().use { service ->
                    val source = sourceFor(FLAG_ON, envOf(service.url, APP_KEY), logged)

                    source.stages(listOf(FLAG)) shouldBe listOf(FlagStage(FLAG, 1))
                    service.paths shouldBe listOf("/api/v1/apps/undercurrent/flags/$FLAG")
                    service.authorizations shouldBe listOf("Bearer $APP_KEY")
                    logged.shouldBeEmpty()
                }
            }

            it("lists each flag off and makes no call while the activation source flag is off") {
                val logged = mutableListOf<String>()
                StubFlagService().use { service ->
                    val source = sourceFor("{}", envOf(service.url, APP_KEY), logged)

                    source.stages(listOf(FLAG)) shouldBe OFF
                    service.paths.shouldBeEmpty()
                    logged.shouldBeEmpty()
                }
            }

            it(
                "lists each flag off with no call and one line without the key when a setting is missing"
            ) {
                StubFlagService().use { service ->
                    listOf(envOf(null, APP_KEY), envOf(service.url, "   ")).forEach { env ->
                        val logged = mutableListOf<String>()

                        sourceFor(FLAG_ON, env, logged).stages(listOf(FLAG)) shouldBe OFF
                        logged shouldHaveSize 1
                        logged.single().contains(APP_KEY) shouldBe false
                    }
                    service.paths.shouldBeEmpty()
                }
            }

            it("lists the flag off and logs one line without the key when the service refuses it") {
                val logged = mutableListOf<String>()
                StubFlagService(401, """{"code":"KEY_UNKNOWN"}""").use { service ->
                    sourceFor(FLAG_ON, envOf(service.url, APP_KEY), logged)
                        .stages(listOf(FLAG)) shouldBe OFF
                }
                logged shouldHaveSize 1
                logged.single().contains("401") shouldBe true
                logged.single().contains(APP_KEY) shouldBe false
            }

            it(
                "lists the flag off and logs one line without the key when the service is unreachable"
            ) {
                val logged = mutableListOf<String>()
                val closed = StubFlagService().also { it.close() }.url

                sourceFor(FLAG_ON, envOf(closed, APP_KEY), logged).stages(listOf(FLAG)) shouldBe OFF
                logged shouldHaveSize 1
                logged.single().contains(APP_KEY) shouldBe false
            }

            it("lists the flag off when an answer holds no whole-number stage") {
                val logged = mutableListOf<String>()
                StubFlagService(200, """{"stage":"one"}""").use { service ->
                    sourceFor(FLAG_ON, envOf(service.url, APP_KEY), logged)
                        .stages(listOf(FLAG)) shouldBe OFF
                }
                logged shouldHaveSize 1
            }
        }
    })

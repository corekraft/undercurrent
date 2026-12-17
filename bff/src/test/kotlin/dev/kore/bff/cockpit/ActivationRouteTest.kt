package dev.kore.bff.cockpit

import com.sun.net.httpserver.HttpServer
import dev.kore.bff.flags.FlagManifest
import dev.kore.bff.flags.FlagStates
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.shouldBe
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

private const val ROUTE = "/api/cockpit/activation"
private const val APP_KEY = "test-app-key-value"
private const val FLAG_ON = """{"undercurrent.cockpit-activation-source":true}"""
private const val SCREEN = "cockpit-screen"
private const val SOURCE = "cockpit-activation-source"
private const val HISTORY = "/history"
private val MANIFEST =
    FlagManifest.parse(
        """
        {"service":"undercurrent","flags":[
          {"name":"undercurrent.cockpit-screen"},
          {"name":"undercurrent.cockpit-activation-source"}
        ]}
        """
            .trimIndent()
    )
private val JSON = JsonMapper.builder().build()

private fun json(text: String): JsonNode = JSON.readTree(text)

private fun recorded(name: String): String =
    ActivationRouteTest::class
        .java
        .getResourceAsStream("/contract/$name")!!
        .use { it.readBytes().decodeToString() }

// A stub of the flag service. It answers the recorded read answer to each read call and the recorded
// history answer to each history call. It records each request path.
private class RecordedFlagService(
    private val refuse: Boolean = false
) : AutoCloseable {
    private val server =
        HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)
    val paths = CopyOnWriteArrayList<String>()
    val url = "http://127.0.0.1:${server.address.port}"

    init {
        server.createContext("/") { exchange ->
            val path = exchange.requestURI.path
            paths += path
            val (status, body) =
                when {
                    refuse -> 401 to """{"code":"KEY_UNKNOWN"}"""
                    path.endsWith(HISTORY) -> 200 to recorded("history-staged-flag.json")
                    else -> 200 to recorded("read-staged-flag.json")
                }
            val bytes = body.toByteArray()
            exchange.sendResponseHeaders(status, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        server.start()
    }

    override fun close() = server.stop(0)
}

private fun mockMvcFor(
    state: String,
    env: Map<String, String>,
    logged: MutableList<String>,
): MockMvc =
    MockMvcBuilders.standaloneSetup(
            ActivationRoute(
                source = sourceFor(state, env, logged),
                states = FlagStates { state },
                manifest = MANIFEST,
            )
        )
        .build()

class ActivationRouteTest :
    DescribeSpec({
        describe("GET /api/cockpit/activation") {
            it(
                "answers the stage and the proof of each flag of the manifest from the recorded answers"
            ) {
                val logged = mutableListOf<String>()
                RecordedFlagService().use { service ->
                    val response =
                        mockMvcFor(FLAG_ON, envOf(service.url, APP_KEY), logged)
                            .perform(get(ROUTE))
                            .andReturn()
                            .response

                    response.status shouldBe 200
                    json(response.contentAsString) shouldBe
                        json(
                            """
                            [
                              {"flag":"$SCREEN","stage":1,"proofs":[
                                {"stage":1,"source":"live-run","reference":"run-0001","digest":"sha256:aaa"}
                              ]},
                              {"flag":"$SOURCE","stage":1,"proofs":[
                                {"stage":1,"source":"live-run","reference":"run-0001","digest":"sha256:aaa"}
                              ]}
                            ]
                            """
                                .trimIndent()
                        )
                    service.paths.sorted() shouldBe
                        listOf(
                            "/api/v1/apps/undercurrent/flags/$SCREEN",
                            "/api/v1/apps/undercurrent/flags/$SCREEN$HISTORY",
                            "/api/v1/apps/undercurrent/flags/$SOURCE",
                            "/api/v1/apps/undercurrent/flags/$SOURCE$HISTORY",
                        )
                }
                logged.shouldBeEmpty()
            }

            it(
                "answers an empty list and makes no call to the flag service while the activation source flag is off"
            ) {
                val logged = mutableListOf<String>()
                RecordedFlagService().use { service ->
                    val response =
                        mockMvcFor("{}", envOf(service.url, APP_KEY), logged)
                            .perform(get(ROUTE))
                            .andReturn()
                            .response

                    response.status shouldBe 200
                    response.contentAsString shouldBe "[]"
                    service.paths.shouldBeEmpty()
                }
                logged.shouldBeEmpty()
            }

            it(
                "lists each flag off with no proof, and logs no line with the app key, when the flag service refuses the calls"
            ) {
                val logged = mutableListOf<String>()
                RecordedFlagService(refuse = true).use { service ->
                    val response =
                        mockMvcFor(FLAG_ON, envOf(service.url, APP_KEY), logged)
                            .perform(get(ROUTE))
                            .andReturn()
                            .response

                    response.status shouldBe 200
                    json(response.contentAsString) shouldBe
                        json(
                            """
                            [
                              {"flag":"$SCREEN","stage":0,"proofs":[]},
                              {"flag":"$SOURCE","stage":0,"proofs":[]}
                            ]
                            """
                                .trimIndent()
                        )
                }
                logged.isEmpty() shouldBe false
                logged.none { it.contains(APP_KEY) } shouldBe true
            }
        }
    })

package dev.kore.bff.platform

import dev.kore.bff.PostgresForTests
import dev.kore.bff.events.EventDispatcher
import dev.kore.bff.events.FakeTable
import dev.kore.bff.events.TEST_PLATFORM_FRAME
import dev.kore.bff.events.serveUntilPoll
import dev.kore.bff.events.tickFrame
import dev.kore.bff.get
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify

private fun filterWith(environment: Map<String, String>): PlatformHeaderFilter =
    PlatformHeaderFilter(PlatformFacts.from(environment::get))

class PlatformHeaderFilterTest :
    DescribeSpec({
        describe("the platform headers on every /api response") {
            it(
                "sets X-Kore-Pod to HOSTNAME and X-Kore-Digest to KORE_IMAGE_DIGEST, and passes the request on"
            ) {
                val request = mock(HttpServletRequest::class.java)
                val response = mock(HttpServletResponse::class.java)
                val chain = mock(FilterChain::class.java)

                filterWith(mapOf("HOSTNAME" to "pod-a", "KORE_IMAGE_DIGEST" to "sha256:abc"))
                    .doFilter(request, response, chain)

                verify(response).setHeader("X-Kore-Pod", "pod-a")
                verify(response).setHeader("X-Kore-Digest", "sha256:abc")
                verify(chain).doFilter(request, response)
            }

            it(
                "sets X-Kore-Digest to an empty value when KORE_IMAGE_DIGEST is unset, and still passes the request on"
            ) {
                val request = mock(HttpServletRequest::class.java)
                val response = mock(HttpServletResponse::class.java)
                val chain = mock(FilterChain::class.java)

                filterWith(mapOf("HOSTNAME" to "pod-a")).doFilter(request, response, chain)

                verify(response).setHeader("X-Kore-Digest", "")
                verify(chain).doFilter(request, response)
            }
        }

        describe("the event stream platform event") {
            it("opens a new stream with one platform event that has no id, before any replay") {
                val table = FakeTable((1L..2L).toList())

                val served =
                    serveUntilPoll(
                        EventDispatcher(table.repository),
                        lastEventId = 0L,
                        closeAtPoll = 3,
                    )

                served.sent shouldContainExactly
                    listOf(TEST_PLATFORM_FRAME, tickFrame(1L), tickFrame(2L))
                TEST_PLATFORM_FRAME.lines().none { it.startsWith("id:") } shouldBe true
                TEST_PLATFORM_FRAME.lines().first() shouldBe "event: platform"
            }
        }

        describe("the platform headers over HTTP") {
            it("answers GET /api/tiles with both X-Kore-Pod and X-Kore-Digest present") {
                val database = PostgresForTests.migratedDatabase()
                val context = startApp(*database.properties().toTypedArray())
                try {
                    val response = context.get("/api/tiles")

                    response.statusCode() shouldBe 200
                    response.headers().firstValue("X-Kore-Pod").isPresent shouldBe true
                    response.headers().firstValue("X-Kore-Digest").isPresent shouldBe true
                } finally {
                    context.close()
                }
            }
        }
    })

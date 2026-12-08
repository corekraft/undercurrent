package dev.kore.bff.platform

import dev.kore.bff.PostgresForTests
import dev.kore.bff.events.EventDispatcher
import dev.kore.bff.events.FakeTable
import dev.kore.bff.events.serveUntilPoll
import dev.kore.bff.events.testPlatformFrame
import dev.kore.bff.events.tickFrame
import dev.kore.bff.get
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactly
import io.kotest.matchers.shouldBe
import io.mockk.Runs
import io.mockk.every
import io.mockk.just
import io.mockk.mockk
import io.mockk.verify
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse

private fun filterWith(environment: Map<String, String>): PlatformHeaderFilter =
    PlatformHeaderFilter(PlatformFacts.from(environment::get))

class PlatformHeaderFilterTest :
    DescribeSpec({
        describe("the platform headers on every /api response") {
            it(
                "sets X-Kore-Pod to HOSTNAME and X-Kore-Digest to KORE_IMAGE_DIGEST, and passes the request on"
            ) {
                val request = mockk<HttpServletRequest>(relaxed = true)
                every { request.getAttribute(any()) } returns null
                val response = mockk<HttpServletResponse>()
                every { response.setHeader(any(), any()) } just Runs
                val chain = mockk<FilterChain>()
                every { chain.doFilter(any(), any()) } just Runs

                filterWith(mapOf("HOSTNAME" to "pod-a", "KORE_IMAGE_DIGEST" to "sha256:abc"))
                    .doFilter(request, response, chain)

                verify(exactly = 1) { response.setHeader("X-Kore-Pod", "pod-a") }
                verify(exactly = 1) { response.setHeader("X-Kore-Digest", "sha256:abc") }
                verify(exactly = 1) { chain.doFilter(request, response) }
            }

            it(
                "sets X-Kore-Digest to an empty value when KORE_IMAGE_DIGEST is unset, and still passes the request on"
            ) {
                val request = mockk<HttpServletRequest>(relaxed = true)
                every { request.getAttribute(any()) } returns null
                val response = mockk<HttpServletResponse>()
                every { response.setHeader(any(), any()) } just Runs
                val chain = mockk<FilterChain>()
                every { chain.doFilter(any(), any()) } just Runs

                filterWith(mapOf("HOSTNAME" to "pod-a")).doFilter(request, response, chain)

                verify(exactly = 1) { response.setHeader("X-Kore-Digest", "") }
                verify(exactly = 1) { chain.doFilter(request, response) }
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
                    listOf(testPlatformFrame(seq = 2L), tickFrame(1L), tickFrame(2L))
                testPlatformFrame(seq = 2L).lines().none { it.startsWith("id:") } shouldBe true
                testPlatformFrame(seq = 2L).lines().first() shouldBe "event: platform"
            }

            it("carries the newest seq of the table as its seq, and 0 when the table is empty") {
                val filled =
                    serveUntilPoll(
                        EventDispatcher(FakeTable((1L..2L).toList()).repository),
                        lastEventId = 0L,
                        closeAtPoll = 1,
                    )
                val empty =
                    serveUntilPoll(
                        EventDispatcher(FakeTable().repository),
                        lastEventId = null,
                        closeAtPoll = 1,
                    )

                filled.sent.first() shouldBe testPlatformFrame(seq = 2L)
                empty.sent.first() shouldBe testPlatformFrame(seq = 0L)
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

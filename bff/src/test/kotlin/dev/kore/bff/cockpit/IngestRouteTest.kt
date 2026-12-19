package dev.kore.bff.cockpit

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldHaveSize
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import java.io.File
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode

private fun allWell(): ObjectNode = fixtureSnapshot("all-well")

private fun fixtureSnapshot(name: String): ObjectNode =
    ObjectMapper().readTree(File("../schema/fixtures/$name.json")) as ObjectNode

private class RecordingAppender(private val answer: AppendResult = AppendResult.Appended) :
    RecordAppender {
    val posts = mutableListOf<SnapshotPost>()

    override fun append(post: SnapshotPost): AppendResult {
        posts += post
        return answer
    }
}

private fun JsonNode.withServiceName(name: String): JsonNode =
    (this as ObjectNode).also { (it.get("services").get(0) as ObjectNode).put("name", name) }

class IngestRouteTest :
    DescribeSpec({
        describe("IngestRoute.post") {
            it("hands a valid snapshot to the appender once and answers 202") {
                val appender = RecordingAppender()
                val result = IngestRoute(appender).post(allWell())

                result shouldBe IngestResult.Appended
                result.httpStatus shouldBe 202
                appender.posts shouldHaveSize 1
            }

            it(
                "hands the valid snapshot to the appender unchanged, so the route keeps no copy of its own"
            ) {
                val appender = RecordingAppender()
                val snapshot = allWell()

                IngestRoute(appender).post(snapshot)

                appender.posts.single().json shouldBe snapshot
            }

            it(
                "refuses a snapshot the schema check rejects with 422 and does not hand it to the appender"
            ) {
                val snapshot = allWell().apply { put("colour", "red") }
                val appender = RecordingAppender()

                val result = IngestRoute(appender).post(snapshot)

                result.httpStatus shouldBe 422
                (result as IngestResult.Invalid).errors.single() shouldContain "colour"
                appender.posts.shouldBeEmpty()
            }

            it(
                "refuses a snapshot the redaction check rejects with 422 and does not hand it to the appender"
            ) {
                val snapshot = allWell().withServiceName("/home/agent/plan.md")
                val appender = RecordingAppender()

                val result = IngestRoute(appender).post(snapshot)

                result shouldBe IngestResult.Redacted(listOf("/services/0/name"))
                result.httpStatus shouldBe 422
                appender.posts.shouldBeEmpty()
            }

            it(
                "hands a snapshot with products and a service domain to the appender and answers 202"
            ) {
                val appender = RecordingAppender()
                val result = IngestRoute(appender).post(fixtureSnapshot("products"))

                result shouldBe IngestResult.Appended
                result.httpStatus shouldBe 202
                appender.posts shouldHaveSize 1
            }

            it(
                "refuses a product whose name holds a home-directory path with 422 and does not hand it to the appender"
            ) {
                val appender = RecordingAppender()

                val result = IngestRoute(appender).post(fixtureSnapshot("refused-product-path"))

                result shouldBe IngestResult.Redacted(listOf("/products/0/name"))
                result.httpStatus shouldBe 422
                appender.posts.shouldBeEmpty()
            }

            it("answers 422 with the appender's reason when the appender refuses the post") {
                val appender =
                    RecordingAppender(AppendResult.Refused("a record with this key exists"))

                val result = IngestRoute(appender).post(allWell())

                result shouldBe IngestResult.Refused("a record with this key exists")
                result.httpStatus shouldBe 422
            }

            it("answers 503 and carries the reason when the appender cannot store the post") {
                val result =
                    IngestRoute(RecordingAppender(AppendResult.Unavailable("records are off")))
                        .post(allWell())

                result shouldBe IngestResult.Unavailable("records are off")
                result.httpStatus shouldBe 503
            }
        }

        describe("RecordAppender") {
            it("gives the appender no method that could overwrite an earlier record") {
                RecordAppender::class.java.declaredMethods.map { it.name }.toSet() shouldBe
                    setOf("append")
            }
        }
    })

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

private fun fixture(name: String): ObjectNode =
    ObjectMapper().readTree(File("../schema/fixtures/$name.json")) as ObjectNode

private fun ObjectNode.firstIdea(): ObjectNode =
    (get("services").get(0).get("ideas").get(0)) as ObjectNode

class SchemaCheckTest :
    DescribeSpec({
        describe("SchemaCheck.check") {
            it("refuses a snapshot with an unknown field and names that field") {
                val errors = SchemaCheck.check(fixture("refused-unknown-field"))

                errors.single() shouldContain "colour"
            }

            it("refuses a snapshot whose idea stage is not allowed and names the value") {
                val snapshot = fixture("all-well")
                snapshot.firstIdea().put("stage", "bogus")

                val errors = SchemaCheck.check(snapshot)

                errors.single() shouldContain "bogus"
            }

            it("accepts the all-well fixture with no error") {
                SchemaCheck.check(fixture("all-well")).shouldBeEmpty()
            }

            it("refuses a snapshot that lacks a required field and names that field") {
                val snapshot = fixture("all-well")
                snapshot.firstIdea().remove("goal")

                val errors = SchemaCheck.check(snapshot)

                errors shouldHaveSize 1
                errors.single() shouldContain "goal"
            }

            it(
                "accepts a snapshot whose mandates section holds the fields of the layout, with a release"
            ) {
                SchemaCheck.check(withMandates(mandateSection())).shouldBeEmpty()
            }

            it("accepts a snapshot with no mandates section") {
                SchemaCheck.check(fixture("all-well")).shouldBeEmpty()
            }

            it("refuses a mandate with a field the layout does not name, and names that field") {
                val section = mandateSection()
                (section.get(0) as ObjectNode).put("colour", "red")

                val errors = SchemaCheck.check(withMandates(section))

                errors.single() shouldContain "colour"
            }

            it("refuses a mandates section that is not a list of mandates") {
                val errors = SchemaCheck.check(withMandates(ObjectMapper().createObjectNode()))

                errors.single() shouldContain "mandates"
            }

            it("accepts a snapshot with a products section and a domain on each service") {
                SchemaCheck.check(fixture("products")).shouldBeEmpty()
            }

            it("refuses a product with a field the layout does not name, and names that field") {
                val snapshot = fixture("products")
                (snapshot.get("products").get(0) as ObjectNode).put("colour", "red")

                val errors = SchemaCheck.check(snapshot)

                errors.single() shouldBe
                    "snapshot.products[0] has an unknown field `colour`. The layout allows: slug, name, domains, lane."
            }

            it("refuses a product that lacks the lane field and names that field") {
                val snapshot = fixture("products")
                (snapshot.get("products").get(0) as ObjectNode).remove("lane")

                val errors = SchemaCheck.check(snapshot)

                errors.single() shouldBe
                    "snapshot.products[0] is missing the required field `lane`."
            }
        }
    })

private const val MANDATE_SECTION =
    """[{"name":"Undercurrent","label":"tier:now-1","tickets":{"closed":12,"total":20},""" +
        """"openPulls":2,"oldestOpenPullHours":30,"lastMergedAt":"2026-12-16T08:10:00Z",""" +
        """"release":{"nonprodCommit":"1111111111111111111111111111111111111111",""" +
        """"mainHead":"2222222222222222222222222222222222222222","behind":true}}]"""

private fun mandateSection(): JsonNode = ObjectMapper().readTree(MANDATE_SECTION)

private fun withMandates(section: JsonNode): ObjectNode =
    fixture("all-well").also { it.set("mandates", section) }

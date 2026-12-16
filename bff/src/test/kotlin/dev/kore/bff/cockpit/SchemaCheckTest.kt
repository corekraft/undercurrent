package dev.kore.bff.cockpit

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldHaveSize
import io.kotest.matchers.string.shouldContain
import java.io.File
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
        }
    })

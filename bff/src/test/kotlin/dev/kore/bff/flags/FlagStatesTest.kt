package dev.kore.bff.flags

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.time.Instant

private const val COCKPIT = "undercurrent.cockpit-screen"
private const val SEARCH = "undercurrent.new-search"

class FlagStatesTest :
    DescribeSpec({
        describe("the flag state file the platform mounts") {
            it("reads every flag off when no state file is mounted") {
                FlagStates { null }.onNames() shouldBe emptySet()
            }

            it("turns on each flag that the flat state file names as true, the shape kore writes") {
                FlagStates { """{"$COCKPIT":true}""" }.onNames() shouldBe setOf(COCKPIT)
            }

            it("reads a flag that the state file names as false as off") {
                FlagStates { """{"$COCKPIT":false,"$SEARCH":true}""" }.onNames() shouldBe
                    setOf(SEARCH)
            }

            it("reads malformed text as every flag off, with no error") {
                FlagStates { """{"$COCKPIT":true""" }.onNames() shouldBe emptySet()
            }

            it("reads a state file that holds no object as every flag off, with no error") {
                FlagStates { """["$COCKPIT"]""" }.onNames() shouldBe emptySet()
            }

            it("reads a value that is not true or false as that flag off, with no error") {
                FlagStates { """{"$COCKPIT":"yes","$SEARCH":true}""" }.onNames() shouldBe
                    setOf(SEARCH)
            }

            it("reads the state file again at most every 30 seconds") {
                var text: String? = """{"$COCKPIT":false}"""
                var clock = Instant.parse("2026-12-16T10:00:00Z")
                val states = FlagStates(now = { clock }) { text }

                states.onNames() shouldBe emptySet()

                text = """{"$COCKPIT":true}"""
                clock = clock.plusSeconds(29)
                states.onNames() shouldBe emptySet()

                clock = clock.plusSeconds(1)
                states.onNames() shouldBe setOf(COCKPIT)
            }
        }
    })

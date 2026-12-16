package dev.kore.bff.flags

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain

class FlagStatesTest :
    DescribeSpec({
        describe("the flag state file the platform mounts") {
            it("reads every flag off when no state file is mounted") {
                FlagStates { null }.onNames() shouldBe emptySet()
            }

            it("refuses a state file that holds no flags object and names the shape it needs") {
                val failure =
                    shouldThrow<IllegalStateException> {
                        FlagStates { """{"on":["undercurrent.cockpit-screen"]}""" }.onNames()
                    }

                failure.message!! shouldContain "flags.json"
                failure.message!! shouldContain """{"flags": {"<name>": true | false}}"""
            }
        }
    })

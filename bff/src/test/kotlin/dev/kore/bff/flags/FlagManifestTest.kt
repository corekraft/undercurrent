package dev.kore.bff.flags

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import tools.jackson.databind.json.JsonMapper

class FlagManifestTest :
    DescribeSpec({
        describe("the flags.yaml manifest") {
            it("lists the flag names of a manifest in the order the manifest declares them") {
                val manifest =
                    FlagManifest.parse(
                        """
                        {"service":"undercurrent","flags":[
                          {"name":"undercurrent.cockpit-screen"},
                          {"name":"undercurrent.new-search"}
                        ]}
                        """
                            .trimIndent()
                    )

                manifest.names shouldBe
                    listOf("undercurrent.cockpit-screen", "undercurrent.new-search")
            }

            it("names the cockpit flags in the flags.yaml on the classpath") {
                val text =
                    javaClass.getResourceAsStream("/flags.yaml")!!.use {
                        it.readBytes().decodeToString()
                    }

                FlagManifest.parse(text).names shouldBe
                    listOf(
                        "undercurrent.cockpit-screen",
                        "undercurrent.cockpit-ingest",
                        "undercurrent.cockpit-availability",
                        "undercurrent.cockpit-heartbeat",
                        "undercurrent.cockpit-records",
                        "undercurrent.cockpit-snapshot",
                        "undercurrent.cockpit-activation-source",
                    )
            }

            it("ships the activation source flag off, as feature-flagged with an owner and an expiry") {
                val text =
                    javaClass.getResourceAsStream("/flags.yaml")!!.use {
                        it.readBytes().decodeToString()
                    }
                val flag =
                    JsonMapper.builder()
                        .build()
                        .readTree(text)
                        .get("flags")
                        .first { it.get("name").asString() == "undercurrent.cockpit-activation-source" }

                flag.get("default").booleanValue() shouldBe false
                flag.get("owner").asString() shouldBe "undercurrent-lead"
                flag.get("safetyPattern").asString() shouldBe "feature-flagged"
                flag.get("expiry").asString() shouldBe "2027-06-30"
            }
        }
    })

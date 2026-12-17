package dev.kore.bff.tiles

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain

private const val ISSUER = "https://keycloak.example/realms/platform"

private fun settingsFrom(vararg pairs: Pair<String, String>): ProberTokenSettings {
    val values = pairs.toMap()
    return ProberTokenSettings.from { values[it] }
}

class ProberTokenSettingsTest :
    DescribeSpec({
        describe("the prober token settings") {
            it("are disabled when neither variable is set, so no bearer token is accepted") {
                settingsFrom() shouldBe ProberTokenSettings.Disabled
                settingsFrom(ProberTokenSettings.ISSUER_VARIABLE to " ") shouldBe
                    ProberTokenSettings.Disabled
            }

            it("are enabled with the issuer and the audience that were set") {
                settingsFrom(
                    ProberTokenSettings.ISSUER_VARIABLE to ISSUER,
                    ProberTokenSettings.AUDIENCE_VARIABLE to "undercurrent",
                ) shouldBe ProberTokenSettings.Enabled(ISSUER, "undercurrent")
            }

            it("refuse to start when only one of the two variables is set, naming both") {
                val failure =
                    shouldThrow<IllegalArgumentException> {
                        settingsFrom(ProberTokenSettings.ISSUER_VARIABLE to ISSUER)
                    }

                failure.message shouldContain ProberTokenSettings.AUDIENCE_VARIABLE
                failure.message shouldContain ProberTokenSettings.ISSUER_VARIABLE
            }
        }
    })

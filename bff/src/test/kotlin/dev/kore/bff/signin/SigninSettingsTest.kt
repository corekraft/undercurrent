package dev.kore.bff.signin

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.string.shouldNotContain

class SigninSettingsTest :
    DescribeSpec({
        val complete =
            mapOf(
                "GOLDEN_PATH_SIGNIN" to "true",
                "OIDC_ISSUER_URI" to "https://issuer.example.test/realms/kore",
                "OIDC_CLIENT_ID" to "golden-path",
                "OIDC_CLIENT_SECRET" to "test-only-secret-value",
            )

        fun from(variables: Map<String, String>): SigninSettings = SigninSettings.from {
            variables[it]
        }

        describe("the sign-in flag") {
            it("is off when the flag variable is absent, and then no OIDC variable is required") {
                from(emptyMap()) shouldBe SigninSettings.Disabled
            }

            it("is off for the value false, even with OIDC variables set") {
                from(mapOf("GOLDEN_PATH_SIGNIN" to "false", "OIDC_CLIENT_SECRET" to "x")) shouldBe
                    SigninSettings.Disabled
            }

            it("treats a blank flag variable as absent") {
                from(mapOf("GOLDEN_PATH_SIGNIN" to " ")) shouldBe SigninSettings.Disabled
            }

            it(
                "refuses a value that is neither true nor false, naming the variable and the value"
            ) {
                val error =
                    shouldThrow<IllegalArgumentException> {
                        from(mapOf("GOLDEN_PATH_SIGNIN" to "yes"))
                    }
                error.message shouldBe
                    "GOLDEN_PATH_SIGNIN must be true or false, not \"yes\"; the Service's chart sets it from the golden-path-signin flag"
            }
        }

        describe("enabled sign-in") {
            it("reads the issuer, client id and client secret from the three variables") {
                val enabled = from(complete) as SigninSettings.Enabled
                enabled.issuerUri shouldBe "https://issuer.example.test/realms/kore"
                enabled.clientId shouldBe "golden-path"
                enabled.clientSecret() shouldBe "test-only-secret-value"
            }

            it("refuses to start when a variable is missing, naming it and never a value") {
                val error =
                    shouldThrow<IllegalStateException> { from(complete - "OIDC_CLIENT_SECRET") }
                error.message shouldBe
                    "OIDC_CLIENT_SECRET is not set; golden-path-signin needs OIDC_ISSUER_URI, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET at run time"
            }

            it("treats a blank OIDC variable as missing") {
                val error =
                    shouldThrow<IllegalStateException> { from(complete + ("OIDC_CLIENT_ID" to "")) }
                error.message shouldBe
                    "OIDC_CLIENT_ID is not set; golden-path-signin needs OIDC_ISSUER_URI, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET at run time"
            }

            it("prints without the client secret") {
                val printed = from(complete).toString()
                printed shouldNotContain "test-only-secret-value"
                printed shouldContain "clientSecret=***"
            }
        }
    })

package dev.kore.bff.tiles

import dev.kore.bff.signin.FakeIssuer
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.time.Instant

class ProberCredentialCheckTest :
    DescribeSpec({
        describe("the prober credential check") {
            val check =
                ProberCredentialCheck(proberJwtDecoder(FakeIssuer.uri, FakeIssuer.PROBER_AUDIENCE))

            it("accepts a bearer token from the configured issuer for the configured audience") {
                check.accepts("Bearer ${FakeIssuer.signedToken()}") shouldBe true
            }

            it("refuses a token from another issuer, another audience, or one that expired") {
                check.accepts(
                    "Bearer ${FakeIssuer.signedToken(issuer = "https://elsewhere.example")}"
                ) shouldBe false
                check.accepts("Bearer ${FakeIssuer.signedToken(audience = "golden-path")}") shouldBe
                    false
                check.accepts(
                    "Bearer ${FakeIssuer.signedToken(expiresAt = Instant.now().minusSeconds(300))}"
                ) shouldBe false
            }

            it("refuses a missing header, a Basic credential, and an empty bearer token") {
                check.accepts(null) shouldBe false
                check.accepts("Basic dXNlcjpwYXNz") shouldBe false
                check.accepts("Bearer ") shouldBe false
            }

            it("refuses every token when no prober settings are set") {
                ProberCredentialCheck(null).accepts("Bearer ${FakeIssuer.signedToken()}") shouldBe
                    false
            }

            it("is built while the issuer is unreachable, and refuses until the issuer answers") {
                val unreachable =
                    ProberCredentialCheck(
                        proberJwtDecoder("http://127.0.0.1:1", FakeIssuer.PROBER_AUDIENCE)
                    )

                unreachable.accepts("Bearer ${FakeIssuer.signedToken()}") shouldBe false
            }
        }
    })

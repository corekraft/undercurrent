package dev.kore.bff.signin

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe

class WhoamiControllerTest :
    DescribeSpec({
        describe("the whoami route") {
            it("answers only the fixed signed-in value, with no detail about the caller") {
                WhoamiController().whoami() shouldBe WhoamiResponse(signedIn = true)
            }
        }
    })

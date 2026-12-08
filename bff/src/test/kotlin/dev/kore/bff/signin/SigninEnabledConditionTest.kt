package dev.kore.bff.signin

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.mockk.every
import io.mockk.mockk
import org.springframework.context.annotation.ConditionContext
import org.springframework.core.env.Environment
import org.springframework.core.type.AnnotatedTypeMetadata

class SigninEnabledConditionTest :
    DescribeSpec({
        fun registers(variables: Map<String, String>): Boolean {
            val environment = mockk<Environment>()
            every { environment.getProperty(any<String>()) } answers
                {
                    variables[firstArg<String>()]
                }
            val context = mockk<ConditionContext>()
            every { context.environment } returns environment
            return SigninEnabledCondition().matches(context, mockk<AnnotatedTypeMetadata>())
        }

        val complete =
            mapOf(
                "GOLDEN_PATH_SIGNIN" to "true",
                "OIDC_ISSUER_URI" to "https://issuer.example.test/realms/kore",
                "OIDC_CLIENT_ID" to "golden-path",
                "OIDC_CLIENT_SECRET" to "test-only-secret-value",
            )

        describe("the whoami route registration") {
            it("is registered only when the flag is exactly true with its OIDC variables set") {
                registers(complete) shouldBe true
            }

            it(
                "is not registered while the flag is absent or false, so the whoami path answers 404"
            ) {
                registers(emptyMap()) shouldBe false
                registers(complete + ("GOLDEN_PATH_SIGNIN" to "false")) shouldBe false
            }
        }
    })

package dev.kore.bff.signin

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import org.springframework.context.annotation.ConditionContext
import org.springframework.core.env.Environment
import org.springframework.core.type.AnnotatedTypeMetadata

class SigninEnabledConditionTest :
    DescribeSpec({
        fun registers(variables: Map<String, String>): Boolean {
            val environment = mock(Environment::class.java)
            `when`(environment.getProperty(anyString())).thenAnswer {
                variables[it.getArgument<String>(0)]
            }
            val context = mock(ConditionContext::class.java)
            `when`(context.environment).thenReturn(environment)
            return SigninEnabledCondition()
                .matches(context, mock(AnnotatedTypeMetadata::class.java))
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

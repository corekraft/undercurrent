package dev.kore.bff.session

import dev.kore.bff.migration.POSTGRES_JDBC_SCHEME
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldNotContain

class SessionStoreSettingsTest :
    DescribeSpec({
        val complete =
            mapOf(
                "spring.datasource.url" to "$POSTGRES_JDBC_SCHEME://db.example.test:5432/sessions",
                "spring.datasource.username" to "app",
                "spring.datasource.password" to "test-only-password-value",
            )

        fun from(variables: Map<String, String>) = SessionStoreSettings.from { variables[it] }

        describe("the session store settings") {
            it("reads the URL, username and password from the three datasource properties") {
                val settings = from(complete)
                settings.url shouldBe "$POSTGRES_JDBC_SCHEME://db.example.test:5432/sessions"
                settings.username shouldBe "app"
                settings.password() shouldBe "test-only-password-value"
            }

            it(
                "refuses to start on a missing or blank value, naming the environment variable and the flag"
            ) {
                for ((property, variable) in
                    listOf(
                        "spring.datasource.url" to "SPRING_DATASOURCE_URL",
                        "spring.datasource.username" to "SPRING_DATASOURCE_USERNAME",
                        "spring.datasource.password" to "SPRING_DATASOURCE_PASSWORD",
                    )) {
                    for (value in listOf(null, " ")) {
                        val variables =
                            complete.toMutableMap().also {
                                if (value == null) it.remove(property) else it[property] = value
                            }
                        val error = shouldThrow<IllegalStateException> { from(variables) }
                        error.message shouldBe
                            "$variable is not set; golden-path-bff-shared-session keeps the sessions in the database the Service's chart claims, which sets SPRING_DATASOURCE_URL, SPRING_DATASOURCE_USERNAME and SPRING_DATASOURCE_PASSWORD"
                    }
                }
            }

            it("is on only when the chart sets GOLDEN_PATH_BFF_SHARED_SESSION to true") {
                SessionStoreSettings.sharedSessionEnabled { null } shouldBe false
                SessionStoreSettings.sharedSessionEnabled { "false" } shouldBe false
                SessionStoreSettings.sharedSessionEnabled { "true" } shouldBe true
            }

            it("refuses a flag value other than true or false, naming the variable and the flag") {
                val error =
                    shouldThrow<IllegalArgumentException> {
                        SessionStoreSettings.sharedSessionEnabled { "yes" }
                    }
                error.message shouldBe
                    "GOLDEN_PATH_BFF_SHARED_SESSION must be true or false, not \"yes\"; the Service's chart sets it from the golden-path-bff-shared-session flag"
            }

            it("prints the settings without the password") {
                from(complete).toString() shouldNotContain "test-only-password-value"
            }
        }
    })

package dev.kore.bff.migration

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe

class MigrationSettingsTest :
    DescribeSpec({
        val complete =
            mapOf(
                "PGHOST" to "db.example.test",
                "PGPORT" to "5432",
                "PGDATABASE" to "undercurrent",
                "PGUSER" to "migrator",
                "PGPASSWORD" to "test-only-password-value",
                "PGSSLMODE" to "require",
            )

        describe("the migration settings") {
            it("builds the JDBC URL from the host, port, database and SSL mode") {
                val settings = MigrationSettings.from { complete[it] }
                settings.url shouldBe
                    "$POSTGRES_JDBC_SCHEME://db.example.test:5432/undercurrent?sslmode=require"
            }

            it("keeps the exact old JDBC URL text") {
                val settings = MigrationSettings.from { complete[it] }
                settings.url shouldBe
                    listOf("jdbc", "postgresql").joinToString(":") +
                        "://db.example.test:5432/undercurrent?sslmode=require"
            }

            it("names the PostgreSQL JDBC scheme as jdbc:postgresql in one shared constant") {
                POSTGRES_JDBC_SCHEME shouldBe "jdbc:postgresql"
            }
        }
    })

package dev.kore.bff.session

import dev.kore.bff.PostgresForTests
import dev.kore.bff.withPool
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.types.shouldBeInstanceOf
import java.sql.SQLException

class SessionTablesTest :
    DescribeSpec({
        describe("the session table check at startup") {
            it(
                "names the missing table, the session database and the migrate command in its message"
            ) {
                withPool(PostgresForTests.emptyDatabase()) { pool ->
                    val failure =
                        shouldThrow<IllegalStateException> {
                            SessionTables(pool).afterPropertiesSet()
                        }
                    failure.message shouldBe
                        "the session table SPRING_SESSION is missing or unreadable in the session database: " +
                            "${failure.cause?.message}; run the migrate command against it before the app starts"
                    failure.cause.shouldBeInstanceOf<SQLException>()
                    failure.cause?.message.orEmpty() shouldContain "spring_session"
                }
            }

            it("passes when every session table exists") {
                withPool(PostgresForTests.migratedDatabase()) { pool ->
                    SessionTables(pool).afterPropertiesSet()
                }
            }
        }
    })

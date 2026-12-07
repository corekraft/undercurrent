package dev.kore.bff.session

import dev.kore.bff.CountingPool
import dev.kore.bff.PostgresForTests
import dev.kore.bff.borrowingOneConnection
import dev.kore.bff.withPool
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.types.shouldBeInstanceOf
import io.kotest.matchers.types.shouldNotBeInstanceOf
import java.sql.Connection
import java.sql.SQLException
import javax.sql.DataSource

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

            it("borrows one pool connection and returns it") {
                withPool(PostgresForTests.migratedDatabase()) { pool ->
                    val counting = CountingPool(pool)
                    counting.borrowingOneConnection { SessionTables(counting).afterPropertiesSet() }
                }
            }

            it("does not report a refused connection as a missing table") {
                withPool(PostgresForTests.migratedDatabase()) { pool ->
                    val refusing =
                        object : DataSource by pool {
                            override fun getConnection(): Connection =
                                throw SQLException("the pool refused a connection")
                        }
                    val failure =
                        shouldThrow<Exception> { SessionTables(refusing).afterPropertiesSet() }
                    failure.shouldNotBeInstanceOf<IllegalStateException>()
                }
            }
        }
    })

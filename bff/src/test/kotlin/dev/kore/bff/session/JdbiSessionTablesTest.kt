package dev.kore.bff.session

import dev.kore.bff.CountingPool
import dev.kore.bff.PostgresForTests
import dev.kore.bff.borrowingOneConnection
import dev.kore.bff.withPool
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.types.shouldBeInstanceOf
import io.kotest.matchers.types.shouldNotBeInstanceOf
import java.sql.Connection
import java.sql.SQLException
import javax.sql.DataSource
import org.jdbi.v3.core.Jdbi

class JdbiSessionTablesTest :
    DescribeSpec({
        describe("the session table check in its JDBI form") {
            it("names the missing table with the same message as the plain JDBC check") {
                withPool(PostgresForTests.emptyDatabase()) { pool ->
                    val plain =
                        shouldThrow<IllegalStateException> {
                            SessionTables(pool).afterPropertiesSet()
                        }
                    val jdbi =
                        shouldThrow<IllegalStateException> {
                            JdbiSessionTables(Jdbi.create(pool)).afterPropertiesSet()
                        }
                    jdbi.message shouldBe plain.message
                    jdbi.cause.shouldBeInstanceOf<SQLException>()
                }
            }

            it("passes when every session table exists") {
                withPool(PostgresForTests.migratedDatabase()) { pool ->
                    JdbiSessionTables(Jdbi.create(pool)).afterPropertiesSet()
                }
            }

            it("borrows one pool connection and returns it") {
                withPool(PostgresForTests.migratedDatabase()) { pool ->
                    val counting = CountingPool(pool)
                    counting.borrowingOneConnection {
                        JdbiSessionTables(Jdbi.create(counting)).afterPropertiesSet()
                    }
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
                        shouldThrow<Exception> {
                            JdbiSessionTables(Jdbi.create(refusing)).afterPropertiesSet()
                        }
                    failure.shouldNotBeInstanceOf<IllegalStateException>()
                }
            }
        }
    })

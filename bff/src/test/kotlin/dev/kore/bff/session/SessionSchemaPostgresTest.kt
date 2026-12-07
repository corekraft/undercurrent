package dev.kore.bff.session

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.util.concurrent.Callable
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import org.springframework.jdbc.datasource.DriverManagerDataSource

class SessionSchemaPostgresTest :
    DescribeSpec({
        if (System.getenv("SESSION_SCHEMA_POSTGRES_URL") != null) {
            describe("the session schema on PostgreSQL") {
                it(
                    "lets replicas that all start at the same moment each create the tables without an error"
                ) {
                    val dataSource =
                        DriverManagerDataSource(
                            System.getenv("SESSION_SCHEMA_POSTGRES_URL"),
                            System.getenv("SESSION_SCHEMA_POSTGRES_USER"),
                            System.getenv("SESSION_SCHEMA_POSTGRES_PASSWORD"),
                        )
                    val replicas = 8
                    val barrier = CyclicBarrier(replicas)
                    val pool = Executors.newFixedThreadPool(replicas)
                    try {
                        val runs =
                            (1..replicas).map {
                                pool.submit(
                                    Callable {
                                        barrier.await()
                                        SessionSchema(dataSource).create()
                                    }
                                )
                            }
                        runs.forEach { it.get() }
                    } finally {
                        pool.shutdownNow()
                    }
                    val tables =
                        dataSource.connection.use { c ->
                            c.createStatement().use { s ->
                                s.executeQuery(
                                        "SELECT COUNT(*) FROM information_schema.tables WHERE table_name IN ('spring_session', 'spring_session_attributes')"
                                    )
                                    .use {
                                        it.next()
                                        it.getInt(1)
                                    }
                            }
                        }
                    tables shouldBe 2
                }
            }
        }
    })

package dev.kore.bff.session

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.assertions.withClue
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.lang.reflect.InvocationHandler
import java.lang.reflect.Method
import java.lang.reflect.Proxy
import java.sql.Connection
import java.sql.DatabaseMetaData
import java.sql.SQLException
import java.sql.Statement
import javax.sql.DataSource
import org.springframework.core.io.ClassPathResource
import org.springframework.jdbc.datasource.DriverManagerDataSource

private fun h2(name: String) =
    DriverManagerDataSource("jdbc:h2:mem:$name;DB_CLOSE_DELAY=-1", "sa", "")

private fun count(
    dataSource: DataSource,
    table: String,
): Int =
    dataSource.connection.use { c ->
        c.createStatement().use { s ->
            s.executeQuery("SELECT COUNT(*) FROM $table").use {
                it.next()
                it.getInt(1)
            }
        }
    }

private fun expectTrue(
    condition: Boolean,
    message: String,
) = withClue(message) { condition shouldBe true }

private fun expectFalse(
    condition: Boolean,
    message: String,
) = withClue(message) { condition shouldBe false }

private inline fun <reified T> proxy(crossinline handler: (Method, Array<out Any?>?) -> Any?): T {
    val invocation = InvocationHandler { _, method, args -> handler(method, args) }
    return Proxy.newProxyInstance(T::class.java.classLoader, arrayOf(T::class.java), invocation)
        as T
}

private class Recorder {
    val calls = mutableListOf<String>()
    var failOn: String? = null
    var failure: Exception = SQLException("boom")

    fun connection(product: String): DataSource {
        val statement =
            proxy<Statement> { method, args ->
                if (method.name == "execute") {
                    val sql = args!![0] as String
                    calls += "execute:${sql.trim().lineSequence().first().take(48)}"
                    if (failOn != null && sql.contains(failOn!!)) throw failure
                    false
                } else {
                    null
                }
            }
        val metaData =
            proxy<DatabaseMetaData> { method, _ ->
                if (method.name == "getDatabaseProductName") product else null
            }
        val connection =
            proxy<Connection> { method, args ->
                when (method.name) {
                    "createStatement" -> {
                        statement
                    }

                    "getMetaData" -> {
                        metaData
                    }

                    "getAutoCommit" -> {
                        true
                    }

                    "setAutoCommit" -> {
                        calls += "autocommit:${args!![0]}"
                        null
                    }

                    "commit" -> {
                        calls += "commit"
                        null
                    }

                    "rollback" -> {
                        calls += "rollback"
                        null
                    }

                    "close" -> {
                        calls += "close"
                        null
                    }

                    else -> {
                        null
                    }
                }
            }
        return proxy<DataSource> { method, _ ->
            if (method.name == "getConnection") connection else null
        }
    }
}

class SessionSchemaTest :
    DescribeSpec({
        describe("the session schema") {
            it("creates the session and attribute tables") {
                val dataSource = h2("schema-create")
                SessionSchema(dataSource).create()
                count(dataSource, "SPRING_SESSION") shouldBe 0
                count(dataSource, "SPRING_SESSION_ATTRIBUTES") shouldBe 0
            }

            it("neither fails nor drops the sessions already stored when it runs again") {
                val dataSource = h2("schema-twice")
                SessionSchema(dataSource).create()
                dataSource.connection.use { c ->
                    c.createStatement().use {
                        it.executeUpdate(
                            "INSERT INTO SPRING_SESSION VALUES ('p1','s1',1,1,1800,2000,'user')"
                        )
                    }
                }
                SessionSchema(dataSource).create()
                count(dataSource, "SPRING_SESSION") shouldBe 1
            }

            it(
                "defines every table and index of the Spring Session PostgreSQL schema it is a copy of"
            ) {
                val upstream =
                    ClassPathResource("org/springframework/session/jdbc/schema-postgresql.sql")
                        .inputStream
                        .bufferedReader()
                        .readText()
                val names =
                    Regex(
                            """CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s+(\w+)""",
                            RegexOption.IGNORE_CASE,
                        )
                        .findAll(upstream)
                        .map { it.groupValues[1] }
                        .toList()
                expectTrue(names.size >= 5, names.toString())
                val ours = SessionSchema.STATEMENTS.joinToString("\n")
                names.forEach {
                    expectTrue(ours.contains(it), "the schema script does not define $it")
                }
                val columns =
                    Regex(
                            """^\s+(\w+)\s+(?:CHAR|BIGINT|INT|VARCHAR|BYTEA)""",
                            setOf(RegexOption.MULTILINE),
                        )
                        .findAll(upstream)
                        .map { it.groupValues[1] }
                        .toSet()
                columns.forEach {
                    expectTrue(ours.contains(it), "the schema script has no column $it")
                }
            }

            it("writes only idempotent statements") {
                SessionSchema.STATEMENTS.forEach {
                    expectTrue(it.contains("IF NOT EXISTS", ignoreCase = true), it)
                }
            }

            it(
                "takes an advisory lock first, then creates, then commits, on PostgreSQL in one transaction"
            ) {
                val recorder = Recorder()
                SessionSchema(recorder.connection("PostgreSQL")).create()
                val calls = recorder.calls
                calls.first() shouldBe "autocommit:false"
                expectTrue(
                    calls[1].startsWith("execute:SELECT pg_advisory_xact_lock"),
                    calls.toString(),
                )
                expectTrue(
                    calls.drop(2).take(SessionSchema.STATEMENTS.size).all {
                        it.startsWith("execute:CREATE")
                    },
                    calls.toString(),
                )
                calls[2 + SessionSchema.STATEMENTS.size] shouldBe "commit"
                expectFalse(calls.contains("rollback"), calls.toString())
            }

            it("rolls the transaction back and surfaces the failure when a statement fails") {
                val recorder = Recorder().apply { failOn = "SPRING_SESSION_ATTRIBUTES" }
                val error =
                    shouldThrow<IllegalStateException> {
                        SessionSchema(recorder.connection("PostgreSQL")).create()
                    }
                expectTrue(error.message!!.contains("session tables"), error.message!!)
                expectTrue(recorder.calls.contains("rollback"), recorder.calls.toString())
                expectFalse(recorder.calls.contains("commit"), recorder.calls.toString())
            }

            it(
                "rethrows an unexpected failure unchanged, rolls back, and does not relabel it as a database URL problem"
            ) {
                val recorder =
                    Recorder().apply {
                        failOn = "SPRING_SESSION_ATTRIBUTES"
                        failure = IllegalStateException("programming error")
                    }
                val error =
                    shouldThrow<IllegalStateException> {
                        SessionSchema(recorder.connection("PostgreSQL")).create()
                    }
                error.message shouldBe "programming error"
                expectTrue(recorder.calls.contains("rollback"), recorder.calls.toString())
                expectFalse(recorder.calls.contains("commit"), recorder.calls.toString())
            }

            it("takes no advisory lock on a database that is not PostgreSQL") {
                val recorder = Recorder()
                SessionSchema(recorder.connection("H2")).create()
                expectFalse(
                    recorder.calls.any { it.contains("advisory") },
                    recorder.calls.toString(),
                )
            }
        }
    })

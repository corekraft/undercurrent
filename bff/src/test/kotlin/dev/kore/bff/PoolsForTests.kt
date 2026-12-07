package dev.kore.bff

import com.zaxxer.hikari.HikariDataSource
import io.kotest.matchers.shouldBe
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Proxy
import java.sql.Connection
import java.util.concurrent.atomic.AtomicInteger
import javax.sql.DataSource

internal fun <T> withPool(
    database: TestDatabase,
    block: (HikariDataSource) -> T,
): T =
    HikariDataSource()
        .apply {
            jdbcUrl = database.url
            username = database.username
            password = database.password
        }
        .use(block)

internal class CountingPool(private val pool: DataSource) : DataSource by pool {
    val borrowed = AtomicInteger()
    val returned = AtomicInteger()

    override fun getConnection(): Connection {
        val connection = pool.connection
        borrowed.incrementAndGet()
        return Proxy.newProxyInstance(
            Connection::class.java.classLoader,
            arrayOf(Connection::class.java),
        ) { _, method, args ->
            if (method.name == "close") returned.incrementAndGet()
            try {
                method.invoke(connection, *(args ?: emptyArray()))
            } catch (failure: InvocationTargetException) {
                throw failure.targetException
            }
        } as Connection
    }
}

internal fun CountingPool.borrowingOneConnection(block: () -> Unit) {
    val borrowedBefore = borrowed.get()
    block()
    borrowed.get() - borrowedBefore shouldBe 1
    returned.get() shouldBe borrowed.get()
}

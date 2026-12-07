package dev.kore.bff.events

import dev.kore.bff.PostgresForTests
import dev.kore.bff.startApp
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import javax.sql.DataSource
import org.springframework.context.ConfigurableApplicationContext

private fun messagesOf(error: Throwable): List<String> {
    val messages = mutableListOf<String>()
    var cause: Throwable? = error
    while (cause != null) {
        messages += cause.message.orEmpty()
        cause = cause.cause
    }
    return messages
}

class EventStoreTest :
    DescribeSpec({
        describe("the event store at startup") {
            it(
                "gives the app an EventRepository but no DataSource bean when the database URL is set"
            ) {
                val database = PostgresForTests.migratedDatabase()
                val context: ConfigurableApplicationContext =
                    startApp(*database.properties().toTypedArray())
                try {
                    context.getBean(EventRepository::class.java).maxSeq() shouldBe 0L
                    context.getBeansOfType(DataSource::class.java).isEmpty() shouldBe true
                } finally {
                    context.close()
                }
            }

            it("gives the app no EventRepository when no database URL is set") {
                val context = startApp()
                try {
                    context.getBeansOfType(EventRepository::class.java).isEmpty() shouldBe true
                } finally {
                    context.close()
                }
            }

            it("gives the app no event stream controller when no database URL is set") {
                val context = startApp()
                try {
                    context.getBeansOfType(EventStreamController::class.java).isEmpty() shouldBe
                        true
                } finally {
                    context.close()
                }
            }

            it(
                "refuses to start when the events table is missing, naming the events table and the migrate command"
            ) {
                val database = PostgresForTests.emptyDatabase()
                val error =
                    shouldThrow<Exception> { startApp(*database.properties().toTypedArray()) }
                messagesOf(error).any {
                    it.contains("events") && it.contains("migrate command")
                } shouldBe true
            }

            it("refuses to start when events.retention is 0, naming events.retention") {
                val error = shouldThrow<Exception> { startApp("events.retention=0") }
                messagesOf(error).any { it.contains("events.retention") } shouldBe true
            }
        }
    })

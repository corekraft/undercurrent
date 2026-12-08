package dev.kore.bff.events

import java.sql.Connection
import java.sql.DriverManager
import java.sql.SQLException
import java.time.Duration
import java.util.Properties
import java.util.concurrent.CopyOnWriteArrayList
import org.postgresql.PGConnection
import org.slf4j.LoggerFactory

const val EVENT_LISTENER_APPLICATION_NAME: String = "undercurrent-event-listener"

private const val NOTIFICATION_CHANNEL: String = "events"
private const val NOTIFICATION_POLL_MILLIS: Int = 500
private const val JOIN_TIMEOUT_MILLIS: Long = 10000L

interface EventHandler {
    fun onEvent(seq: Long)

    fun onReconnect()
}

class EventListener(
    private val url: String,
    private val username: String,
    private val password: String,
    private val retryWait: Duration = Duration.ofSeconds(1),
) : AutoCloseable {
    private val log = LoggerFactory.getLogger(EventListener::class.java)
    private val handlers = CopyOnWriteArrayList<EventHandler>()

    @Volatile private var running = false

    private var thread: Thread? = null

    fun register(handler: EventHandler) {
        handlers += handler
    }

    @Synchronized
    fun start() {
        check(thread == null) { "the event listener is already started" }
        running = true
        thread =
            Thread({ serve() }, "event-listener").apply {
                isDaemon = true
                start()
            }
    }

    @Synchronized
    override fun close() {
        running = false
        thread?.join(JOIN_TIMEOUT_MILLIS)
        thread = null
    }

    private fun serve() {
        var attempted = false
        while (running) {
            runSession(reconnect = attempted)
            attempted = true
        }
    }

    private fun runSession(reconnect: Boolean) {
        try {
            connect().use { connection ->
                listen(connection)
                if (reconnect) notifyHandlers { it.onReconnect() }
                deliver(connection.unwrap(PGConnection::class.java))
            }
        } catch (expectedDrop: SQLException) {
            pauseBeforeRetry()
        }
    }

    private fun connect(): Connection {
        val properties =
            Properties().apply {
                setProperty("user", username)
                setProperty("password", password)
                setProperty("ApplicationName", EVENT_LISTENER_APPLICATION_NAME)
            }
        return DriverManager.getConnection(url, properties)
    }

    private fun listen(connection: Connection) {
        connection.createStatement().use { it.execute("LISTEN $NOTIFICATION_CHANNEL") }
    }

    private fun deliver(connection: PGConnection) {
        while (running) {
            connection.getNotifications(NOTIFICATION_POLL_MILLIS)?.forEach { notification ->
                val seq = notification.parameter.toLong()
                notifyHandlers { it.onEvent(seq) }
            }
        }
    }

    private fun notifyHandlers(call: (EventHandler) -> Unit) {
        handlers.forEach { handler ->
            runCatching { call(handler) }
                .onFailure { failure ->
                    log.error("an event handler failed, and the listener keeps running", failure)
                }
        }
    }

    private fun pauseBeforeRetry() {
        if (running) Thread.sleep(retryWait.toMillis())
    }
}

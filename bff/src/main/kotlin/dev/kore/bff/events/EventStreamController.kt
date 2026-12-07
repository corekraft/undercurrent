package dev.kore.bff.events

import java.util.concurrent.atomic.AtomicBoolean
import org.springframework.context.annotation.Conditional
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter

const val LAST_EVENT_ID_HEADER = "Last-Event-ID"

class InvalidLastEventId(raw: String) :
    IllegalArgumentException(
        "$LAST_EVENT_ID_HEADER must be a whole number of 0 or more, not \"$raw\""
    )

data class EventStreamError(val error: String)

@RestController
@RequestMapping("/api/events")
@Conditional(EventDatabaseCondition::class)
class EventStreamController(
    private val repository: EventRepository,
    private val settings: EventSettings,
    private val heartbeat: HeartbeatSettings,
) {
    @GetMapping(produces = [MediaType.TEXT_EVENT_STREAM_VALUE])
    fun stream(
        @RequestHeader(LAST_EVENT_ID_HEADER, required = false) lastEventId: String?
    ): ResponseEntity<ResponseBodyEmitter> {
        val cursor = cursorFrom(lastEventId)
        val stream =
            EventStream(repository, settings.pollInterval, heartbeat.interval, SystemStreamClock)
        val connected = AtomicBoolean(true)
        val emitter =
            ResponseBodyEmitter(-1L).apply {
                onCompletion { connected.set(false) }
                onError { connected.set(false) }
            }
        Thread(
                {
                    try {
                        stream.serve(cursor, isOpen = { connected.get() }) { frame ->
                            emitter.send(frame)
                        }
                    } finally {
                        emitter.complete()
                    }
                },
                "event-stream",
            )
            .apply { isDaemon = true }
            .start()
        return ResponseEntity.ok().contentType(MediaType.TEXT_EVENT_STREAM).body(emitter)
    }

    @ExceptionHandler(InvalidLastEventId::class)
    fun invalid(failure: InvalidLastEventId): ResponseEntity<EventStreamError> =
        ResponseEntity.badRequest().body(EventStreamError(failure.message.orEmpty()))

    private fun cursorFrom(raw: String?): Long? {
        if (raw.isNullOrBlank()) return null
        val value = raw.trim().toLongOrNull()
        if (value == null || value < 0) throw InvalidLastEventId(raw)
        return value
    }
}

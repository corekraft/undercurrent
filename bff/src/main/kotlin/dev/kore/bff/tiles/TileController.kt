package dev.kore.bff.tiles

import dev.kore.bff.events.EventDatabaseCondition
import dev.kore.bff.events.EventRepository
import dev.kore.bff.events.EventSettings
import dev.kore.bff.signin.SigninSettings
import java.security.Principal
import org.springframework.context.annotation.Conditional
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.HttpMediaTypeNotSupportedException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import tools.jackson.databind.ObjectMapper

data class WriteResponse(val seq: Long)

data class ErrorResponse(val error: String)

@RestController
@RequestMapping("/api/tiles")
@Conditional(EventDatabaseCondition::class)
class TileController(
    private val repository: EventRepository,
    private val settings: EventSettings,
    private val snapshot: TileSnapshot,
    private val mapper: ObjectMapper,
    private val signin: SigninSettings,
) {
    @PostMapping
    fun write(
        @RequestBody body: Map<String, Any?>,
        writer: Principal?,
        @RequestHeader(WRITE_HEADER, required = false) writeHeader: String?,
    ): ResponseEntity<WriteResponse> {
        val tile = tileFrom(body)
        val refusal = writeRefusal(signin, signedIn = writer != null, tile, writeHeader)
        if (refusal != null) return ResponseEntity.status(refusal).build()
        val seq =
            repository.append(
                TILE_KIND,
                mapper.writeValueAsString(tile),
                settings.retention,
            )
        return ResponseEntity.status(HttpStatus.CREATED).body(WriteResponse(seq))
    }

    @GetMapping fun read(): TileBoard = snapshot.read()

    @ExceptionHandler(InvalidTile::class)
    fun invalid(failure: InvalidTile): ResponseEntity<ErrorResponse> =
        ResponseEntity.badRequest().body(ErrorResponse(failure.message.orEmpty()))

    @ExceptionHandler(
        HttpMessageNotReadableException::class,
        HttpMediaTypeNotSupportedException::class,
    )
    fun unreadable(): ResponseEntity<ErrorResponse> =
        ResponseEntity.badRequest().body(ErrorResponse("the body must be a tile as a JSON object"))
}

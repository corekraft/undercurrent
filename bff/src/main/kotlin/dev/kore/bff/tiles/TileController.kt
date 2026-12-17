package dev.kore.bff.tiles

import dev.kore.bff.events.EventDatabaseCondition
import dev.kore.bff.events.EventRepository
import dev.kore.bff.events.EventSettings
import dev.kore.bff.signin.SigninSettings
import jakarta.servlet.http.HttpServletRequest
import org.springframework.context.annotation.Conditional
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.HttpMediaTypeNotSupportedException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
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
    private val prober: ProberCredentialCheck,
) {
    @PostMapping
    fun write(
        @RequestBody body: Map<String, Any?>,
        request: HttpServletRequest,
    ): ResponseEntity<WriteResponse> {
        val authorization = request.getHeader(HttpHeaders.AUTHORIZATION)
        return if (isBearer(authorization)) {
            proberWrite(authorization, body)
        } else {
            sessionWrite(body, request)
        }
    }

    private fun proberWrite(
        authorization: String?,
        body: Map<String, Any?>,
    ): ResponseEntity<WriteResponse> =
        if (prober.accepts(authorization)) {
            store(tileFrom(body))
        } else {
            ResponseEntity.status(HttpStatus.UNAUTHORIZED).build()
        }

    private fun sessionWrite(
        body: Map<String, Any?>,
        request: HttpServletRequest,
    ): ResponseEntity<WriteResponse> {
        val signedIn = request.userPrincipal != null
        val writeHeader = request.getHeader(WRITE_HEADER)
        val unmarked = headerRefusal(signin, signedIn, writeHeader)
        if (unmarked != null) return ResponseEntity.status(unmarked).build()
        val tile = tileFrom(body)
        val refusal = writeRefusal(signin, signedIn, tile, writeHeader)
        return if (refusal != null) ResponseEntity.status(refusal).build() else store(tile)
    }

    private fun store(tile: Tile): ResponseEntity<WriteResponse> {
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
    fun unreadable(
        failure: Exception,
        request: HttpServletRequest,
    ): ResponseEntity<ErrorResponse> {
        val authorization = request.getHeader(HttpHeaders.AUTHORIZATION)
        if (isBearer(authorization) && !prober.accepts(authorization)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build()
        }
        val signedIn = request.userPrincipal != null
        val unmarked = headerRefusal(signin, signedIn, request.getHeader(WRITE_HEADER))
        return when {
            unmarked != null -> {
                ResponseEntity.status(unmarked).build()
            }

            signin is SigninSettings.Disabled || signedIn -> {
                throw failure
            }

            else -> {
                ResponseEntity.badRequest()
                    .body(ErrorResponse("the body must be a tile as a JSON object"))
            }
        }
    }
}

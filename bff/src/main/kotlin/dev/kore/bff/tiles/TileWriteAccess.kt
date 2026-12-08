package dev.kore.bff.tiles

import dev.kore.bff.signin.SigninSettings
import org.springframework.http.HttpStatus

const val WRITE_HEADER = "X-Undercurrent-Write"

private const val WRITE_HEADER_VALUE = "1"
private const val PROBE_COORDINATE = -1

fun headerRefusal(
    signin: SigninSettings,
    signedIn: Boolean,
    writeHeader: String?,
): HttpStatus? =
    HttpStatus.FORBIDDEN.takeIf {
        signin is SigninSettings.Enabled && signedIn && writeHeader != WRITE_HEADER_VALUE
    }

fun writeRefusal(
    signin: SigninSettings,
    signedIn: Boolean,
    tile: Tile,
    writeHeader: String?,
): HttpStatus? =
    when {
        signin is SigninSettings.Disabled -> null
        signedIn -> headerRefusal(signin, signedIn, writeHeader)
        tile.x == PROBE_COORDINATE && tile.y == PROBE_COORDINATE -> null
        else -> HttpStatus.UNAUTHORIZED
    }

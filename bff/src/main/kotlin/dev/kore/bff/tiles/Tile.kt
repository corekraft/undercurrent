package dev.kore.bff.tiles

const val TILE_KIND = "tile"

const val BOARD_SIZE = 16

private val HEX_COLOR = Regex("^#[0-9a-fA-F]{6}$")

data class Tile(
    val x: Int,
    val y: Int,
    val color: String,
)

class InvalidTile(
    val field: String,
    message: String,
) : IllegalArgumentException(message)

internal const val PROBE_COORDINATE = -1

fun tileFrom(body: Map<String, Any?>): Tile {
    val x = wholeNumber(body, "x")
    val y = wholeNumber(body, "y")
    cellOnBoardOrProbe(x, y)
    return Tile(x = x, y = y, color = color(body))
}

private fun cellOnBoardOrProbe(
    x: Int,
    y: Int,
) {
    val onBoard = x in 0 until BOARD_SIZE && y in 0 until BOARD_SIZE
    val probe = x == PROBE_COORDINATE && y == PROBE_COORDINATE
    if (!onBoard && !probe) {
        throw InvalidTile("x", "x and y must be 0 to 15, or both -1")
    }
}

private fun wholeNumber(
    body: Map<String, Any?>,
    field: String,
): Int =
    when (val value = body[field]) {
        null -> {
            throw InvalidTile(field, "$field is required")
        }

        is Int -> {
            value
        }

        else -> {
            throw InvalidTile(
                field,
                "$field must be a whole number from ${Int.MIN_VALUE} to ${Int.MAX_VALUE}",
            )
        }
    }

private fun color(body: Map<String, Any?>): String =
    when (val value = body["color"]) {
        null -> {
            throw InvalidTile("color", "color is required")
        }

        is String -> {
            if (HEX_COLOR.matches(value)) value else throw colorBad()
        }

        else -> {
            throw colorBad()
        }
    }

private fun colorBad(): InvalidTile =
    InvalidTile("color", "color must be # and 6 hexadecimal digits")

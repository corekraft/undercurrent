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

fun tileFrom(body: Map<String, Any?>): Tile =
    Tile(
        x = wholeNumber(body, "x"),
        y = wholeNumber(body, "y"),
        color = color(body),
    )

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

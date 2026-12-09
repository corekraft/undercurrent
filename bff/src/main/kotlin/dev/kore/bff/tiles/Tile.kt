package dev.kore.bff.tiles

const val TILE_KIND = "tile"

const val BOARD_SIZE = 16

private const val COLOR_MIN_CHARACTERS = 1
private const val COLOR_MAX_CHARACTERS = 16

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
            val length = value.codePointCount(0, value.length)
            if (length in COLOR_MIN_CHARACTERS..COLOR_MAX_CHARACTERS) value else throw colorBad()
        }

        else -> {
            throw colorBad()
        }
    }

private fun colorBad(): InvalidTile =
    InvalidTile(
        "color",
        "color must be text of $COLOR_MIN_CHARACTERS to $COLOR_MAX_CHARACTERS characters",
    )

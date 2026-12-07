package dev.kore.bff.tiles

import dev.kore.bff.events.EventDatabaseCondition
import dev.kore.bff.events.EventRepository
import org.springframework.context.annotation.Conditional
import org.springframework.stereotype.Component
import tools.jackson.databind.ObjectMapper

data class TileBoard(
    val seq: Long,
    val tiles: List<Tile>,
)

@Component
@Conditional(EventDatabaseCondition::class)
class TileSnapshot(
    private val repository: EventRepository,
    private val mapper: ObjectMapper,
) {
    fun read(): TileBoard {
        val seq = repository.maxSeq()
        val tiles = LinkedHashMap<Pair<Int, Int>, Tile>()
        repository
            .readAfter(0L)
            .filter { it.kind == TILE_KIND }
            .forEach { event ->
                val tile = mapper.readValue(event.payload, Tile::class.java)
                tiles[tile.x to tile.y] = tile
            }
        return TileBoard(seq, tiles.values.sortedWith(compareBy({ it.y }, { it.x })))
    }
}

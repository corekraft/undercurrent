package dev.kore.bff.tiles

import dev.kore.bff.PostgresForTests
import dev.kore.bff.get
import dev.kore.bff.port
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import org.springframework.context.ConfigurableApplicationContext

private fun ConfigurableApplicationContext.writeTile(
    x: Int,
    y: Int,
    color: String,
) {
    val request =
        HttpRequest.newBuilder(URI.create("http://localhost:${port()}/api/tiles"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString("""{"x":$x,"y":$y,"color":"$color"}"""))
            .build()
    HttpClient.newHttpClient()
        .send(request, HttpResponse.BodyHandlers.ofString())
        .statusCode() shouldBe 201
}

class TileTrimApiTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeEach {
            val database = PostgresForTests.migratedDatabase()
            context = startApp("events.retention=2", *database.properties().toTypedArray())
        }
        afterEach { context.close() }

        describe("the tile read route after the trim of old events") {
            it("still shows the tile of a board cell after more probe writes than the retention") {
                context.writeTile(0, 0, "#ff0000")
                repeat(5) { context.writeTile(-1, -1, "#00ff00") }

                context.get("/api/tiles").body() shouldBe
                    """{"seq":6,"tiles":[{"x":-1,"y":-1,"color":"#00ff00"},{"x":0,"y":0,"color":"#ff0000"}]}"""
            }

            it("shows the second colour of a cell that was written twice before the trim") {
                context.writeTile(0, 0, "#ff0000")
                context.writeTile(0, 0, "#0000ff")
                repeat(3) { context.writeTile(-1, -1, "#00ff00") }

                context.get("/api/tiles").body() shouldBe
                    """{"seq":5,"tiles":[{"x":-1,"y":-1,"color":"#00ff00"},{"x":0,"y":0,"color":"#0000ff"}]}"""
            }
        }
    })

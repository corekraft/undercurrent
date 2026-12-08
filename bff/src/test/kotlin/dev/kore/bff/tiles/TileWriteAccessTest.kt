package dev.kore.bff.tiles

import dev.kore.bff.signin.SigninSettings
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import org.springframework.http.HttpStatus

private val SIGNIN_ON = SigninSettings.Enabled("issuer", "client", "test-only-secret-value")

private val BOARD_CELL = Tile(1, 2, "red")
private val PROBE_CELL = Tile(-1, -1, "red")

class TileWriteAccessTest :
    DescribeSpec({
        describe("a tile write with sign-in on and no signed-in user") {
            fun refusalFor(
                tile: Tile,
                writeHeader: String? = null,
            ): HttpStatus? = writeRefusal(SIGNIN_ON, signedIn = false, tile, writeHeader)

            it("is refused as unauthorized for a board cell, with or without the write header") {
                refusalFor(BOARD_CELL) shouldBe HttpStatus.UNAUTHORIZED
                refusalFor(BOARD_CELL, "1") shouldBe HttpStatus.UNAUTHORIZED
            }

            it("is refused as unauthorized when only one of x and y is -1") {
                refusalFor(Tile(-1, 0, "red")) shouldBe HttpStatus.UNAUTHORIZED
                refusalFor(Tile(0, -1, "red")) shouldBe HttpStatus.UNAUTHORIZED
            }

            it("is admitted for the probe cell with no write header") {
                refusalFor(PROBE_CELL) shouldBe null
            }
        }

        describe("a tile write with sign-in on and a signed-in user") {
            fun refusalFor(
                tile: Tile,
                writeHeader: String?,
            ): HttpStatus? = writeRefusal(SIGNIN_ON, signedIn = true, tile, writeHeader)

            it("is admitted with the write header") { refusalFor(BOARD_CELL, "1") shouldBe null }

            it("is forbidden with no header or a different value, the probe cell included") {
                listOf(null, "", "true", "1,1").forEach {
                    refusalFor(BOARD_CELL, it) shouldBe HttpStatus.FORBIDDEN
                    refusalFor(PROBE_CELL, it) shouldBe HttpStatus.FORBIDDEN
                }
            }
        }

        describe("a tile write with sign-in off") {
            it("is admitted with no signed-in user and no write header") {
                writeRefusal(SigninSettings.Disabled, signedIn = false, BOARD_CELL, null) shouldBe
                    null
            }
        }
    })

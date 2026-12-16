package dev.kore.bff.flags

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.setup.MockMvcBuilders

private const val COCKPIT = "undercurrent.cockpit-screen"
private const val SEARCH = "undercurrent.new-search"

private fun mockMvcFor(
    declared: List<String>,
    stateFile: String?,
): MockMvc =
    MockMvcBuilders.standaloneSetup(
            FlagController(FlagManifest(declared), FlagStates { stateFile })
        )
        .build()

private fun MockMvc.flagsBody(): String =
    perform(get("/api/flags")).andReturn().response.contentAsString

class FlagControllerTest :
    DescribeSpec({
        describe("GET /api/flags") {
            it(
                "answers each flag that flags.yaml declares, with its state, in the order declared"
            ) {
                val mvc = mockMvcFor(listOf(COCKPIT, SEARCH), """{"flags":{"$COCKPIT":true}}""")

                mvc.flagsBody() shouldBe
                    """{"flags":[{"name":"$COCKPIT","on":true},{"name":"$SEARCH","on":false}]}"""
            }

            it(
                "reads a flag off when the state file leaves it out and on when the state file turns it on"
            ) {
                val mvc = mockMvcFor(listOf(COCKPIT, SEARCH), """{"flags":{"$SEARCH":true}}""")

                mvc.flagsBody() shouldBe
                    """{"flags":[{"name":"$COCKPIT","on":false},{"name":"$SEARCH","on":true}]}"""
            }

            it("returns no value other than each flag's name and its on state") {
                val mvc =
                    mockMvcFor(
                        listOf(COCKPIT),
                        """{"flags":{"$COCKPIT":true},"owner":"someone","token":"not-for-the-browser"}""",
                    )

                mvc.flagsBody() shouldBe """{"flags":[{"name":"$COCKPIT","on":true}]}"""
            }
        }
    })

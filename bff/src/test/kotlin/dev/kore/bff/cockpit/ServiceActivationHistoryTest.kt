package dev.kore.bff.cockpit

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.collections.shouldHaveSize
import io.kotest.matchers.shouldBe

private const val FLAG = "cockpit-look-first-title"
private const val FLAG_ON = """{"undercurrent.cockpit-activation-source":true}"""
private const val APP_KEY = "test-app-key-value"
private const val HISTORY_PATH = "/api/v1/apps/undercurrent/flags/$FLAG/history"
private val NO_PROOF = mapOf(FLAG to emptyList<StageProof>())

// The history answer is a byte-for-byte copy of kore's recorded answer of the history call, at
// kore commit 05e42bfef2. The README in the contract folder names the origin.
private fun recordedHistoryAnswer(): String =
    ServiceActivationHistoryTest::class
        .java
        .getResourceAsStream("/contract/history-staged-flag.json")!!
        .use { it.readBytes().decodeToString() }

class ServiceActivationHistoryTest :
    DescribeSpec({
        describe(
            "the activation source that reads the proof of each stage from the flag service history call"
        ) {
            it(
                "returns the proof of the staged change from the recorded answer of the history call"
            ) {
                val logged = mutableListOf<String>()
                StubFlagService(body = recordedHistoryAnswer()).use { service ->
                    val source = sourceFor(FLAG_ON, envOf(service.url, APP_KEY), logged)

                    source.proofs(listOf(FLAG)) shouldBe
                        mapOf(FLAG to listOf(StageProof(1, "live-run", "run-0001", "sha256:aaa")))
                    service.paths shouldBe listOf(HISTORY_PATH)
                    service.authorizations shouldBe listOf("Bearer $APP_KEY")
                    logged.shouldBeEmpty()
                }
            }

            it(
                "makes no history call and returns no proof while the activation source flag is off"
            ) {
                val logged = mutableListOf<String>()
                StubFlagService(body = recordedHistoryAnswer()).use { service ->
                    sourceFor("{}", envOf(service.url, APP_KEY), logged)
                        .proofs(listOf(FLAG)) shouldBe NO_PROOF
                    service.paths.shouldBeEmpty()
                    logged.shouldBeEmpty()
                }
            }

            it(
                "returns no proof with no call and one line without the key when a setting is missing"
            ) {
                StubFlagService(body = recordedHistoryAnswer()).use { service ->
                    listOf(envOf(null, APP_KEY), envOf(service.url, "   ")).forEach { env ->
                        val logged = mutableListOf<String>()

                        sourceFor(FLAG_ON, env, logged).proofs(listOf(FLAG)) shouldBe NO_PROOF
                        logged shouldHaveSize 1
                        logged.single().contains(APP_KEY) shouldBe false
                    }
                    service.paths.shouldBeEmpty()
                }
            }

            it(
                "returns no proof and logs one line without the key when the service refuses the history call"
            ) {
                val logged = mutableListOf<String>()
                StubFlagService(401, """{"code":"KEY_UNKNOWN"}""").use { service ->
                    sourceFor(FLAG_ON, envOf(service.url, APP_KEY), logged)
                        .proofs(listOf(FLAG)) shouldBe NO_PROOF
                }
                logged shouldHaveSize 1
                logged.single().contains("401") shouldBe true
                logged.single().contains(APP_KEY) shouldBe false
            }

            it(
                "returns no proof and logs one line without the key when the service is unreachable"
            ) {
                val logged = mutableListOf<String>()
                val closed = StubFlagService().also { it.close() }.url

                sourceFor(FLAG_ON, envOf(closed, APP_KEY), logged).proofs(listOf(FLAG)) shouldBe
                    NO_PROOF
                logged shouldHaveSize 1
                logged.single().contains(APP_KEY) shouldBe false
            }

            it("returns no proof and logs one line when an answer is not a list of changes") {
                val logged = mutableListOf<String>()
                StubFlagService(200, """{"stage":1}""").use { service ->
                    sourceFor(FLAG_ON, envOf(service.url, APP_KEY), logged)
                        .proofs(listOf(FLAG)) shouldBe NO_PROOF
                }
                logged shouldHaveSize 1
            }

            it(
                "returns the proofs of the changes that hold a whole stage and a full proof, oldest first"
            ) {
                val logged = mutableListOf<String>()
                val answer =
                    """
                    [
                      {"kind":"advance","at":"2027-01-01T00:00:00Z","actor":"a","role":"platform-agent","reason":"r","proof":{"source":"live-run","reference":"run-0001","digest":"sha256:aaa"},"from_stage":0,"to_stage":1},
                      {"kind":"advance","at":"2027-01-01T00:00:00Z","actor":"a","role":"platform-agent","reason":"r","proof":{"source":"live-run","reference":"run-0002","digest":"sha256:bbb"},"from_stage":1,"to_stage":null},
                      {"kind":"advance","at":"2027-01-01T00:00:00Z","actor":"a","role":"platform-agent","reason":"r","proof":{"source":"live-run","reference":"run-0003"},"from_stage":1,"to_stage":2},
                      {"kind":"advance","at":"2027-01-01T00:00:00Z","actor":"a","role":"platform-agent","reason":"r","proof":{"source":"live-run","reference":"run-0004","digest":"sha256:ddd"},"from_stage":2,"to_stage":3}
                    ]
                    """
                StubFlagService(200, answer).use { service ->
                    sourceFor(FLAG_ON, envOf(service.url, APP_KEY), logged)
                        .proofs(listOf(FLAG)) shouldBe
                        mapOf(
                            FLAG to
                                listOf(
                                    StageProof(1, "live-run", "run-0001", "sha256:aaa"),
                                    StageProof(3, "live-run", "run-0004", "sha256:ddd"),
                                )
                        )
                }
                logged.shouldBeEmpty()
            }

            it("returns no proof and logs nothing when the flag has no change with a proof yet") {
                val logged = mutableListOf<String>()
                val declareOnly =
                    """[{"kind":"declare","at":"2027-01-01T00:00:00Z","actor":"a","role":"platform-agent","reason":"r","proof":null,"from_stage":null,"to_stage":0}]"""
                StubFlagService(200, declareOnly).use { service ->
                    sourceFor(FLAG_ON, envOf(service.url, APP_KEY), logged)
                        .proofs(listOf(FLAG)) shouldBe NO_PROOF
                }
                logged.shouldBeEmpty()
            }
        }
    })

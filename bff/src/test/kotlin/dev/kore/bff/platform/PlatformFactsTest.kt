package dev.kore.bff.platform

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.collections.shouldContainExactlyInAnyOrder
import io.kotest.matchers.shouldBe

class PlatformFactsTest :
    DescribeSpec({
        describe("the platform facts read from the environment") {
            it("takes the pod from HOSTNAME and the digest from KORE_IMAGE_DIGEST") {
                val environment = mapOf("HOSTNAME" to "pod-a", "KORE_IMAGE_DIGEST" to "sha256:abc")

                PlatformFacts.from(environment::get) shouldBe
                    PlatformFacts(pod = "pod-a", digest = "sha256:abc")
            }

            it("gives an empty value for a variable that is unset, and does not fail") {
                PlatformFacts.from { null } shouldBe PlatformFacts(pod = "", digest = "")
            }

            it("reads only HOSTNAME and KORE_IMAGE_DIGEST, never any other variable") {
                val read = mutableListOf<String>()

                PlatformFacts.from { name ->
                    read += name
                    null
                }

                read shouldContainExactlyInAnyOrder listOf("HOSTNAME", "KORE_IMAGE_DIGEST")
            }
        }
    })

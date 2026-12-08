package dev.kore.bff.platform

data class PlatformFacts(
    val pod: String,
    val digest: String,
) {
    companion object {
        const val POD_VARIABLE = "HOSTNAME"
        const val DIGEST_VARIABLE = "KORE_IMAGE_DIGEST"

        fun from(lookup: (String) -> String?): PlatformFacts =
            PlatformFacts(
                pod = lookup(POD_VARIABLE).orEmpty(),
                digest = lookup(DIGEST_VARIABLE).orEmpty(),
            )
    }
}

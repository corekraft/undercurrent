package dev.kore.bff.cockpit

private const val POSTS_PER_MINUTE = 60
private const val MINUTE_MILLIS = 60_000L

// Admits at most sixty posts a minute from each credential. The count is a fixed one-minute
// window held in memory, so each replica counts on its own. It starts again at each whole minute.
class RateLimit(private val clock: () -> Long = System::currentTimeMillis) {
    private var minute = -1L
    private val counts = HashMap<String, Int>()

    @Synchronized
    fun admit(credential: String): Boolean {
        val now = clock() / MINUTE_MILLIS
        if (now != minute) {
            minute = now
            counts.clear()
        }
        val sent = counts.getOrDefault(credential, 0)
        val admitted = sent < POSTS_PER_MINUTE
        if (admitted) counts[credential] = sent + 1
        return admitted
    }
}

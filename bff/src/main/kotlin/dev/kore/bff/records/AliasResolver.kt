package dev.kore.bff.records

import java.math.BigInteger
import java.nio.ByteBuffer
import java.security.SecureRandom

enum class SubjectKind(val wire: String) {
    IDEA("idea"),
    PLAN("plan"),
    PLANSTEP("planstep"),
    FLAG("flag"),
    UPTIMEDAY("uptimeday"),
    ACTIVATION("activation"),
    MANDATES("mandates"),
}

enum class AliasKind(val wire: String) {
    IDEAFILE("ideafile"),
    PLANFILE("planfile"),
    FLAGNAME("flagname"),
    TICKET("ticket"),
    TITLE("title"),
}

enum class ChangeKind(val wire: String) {
    CREATED("created"),
    CHANGED("changed"),
    STATE_CHANGED("stateChanged"),
    DROPPED("dropped"),
    REPLACED("replaced"),
}

data class Alias(
    val kind: AliasKind,
    val name: String,
)

data class Observation(
    val service: String,
    val kind: SubjectKind,
    val aliases: List<Alias>,
    val splitFrom: String? = null,
) {
    init {
        require(service.isNotBlank() && ':' !in service) {
            "The service `$service` cannot be part of a subject key. " +
                "Use a name with no colon and no blank, such as `undercurrent`."
        }
        require(aliases.isNotEmpty()) {
            "The observation of `$service` names no alias, so nothing could find its key again. " +
                "Pass at least one alias, such as a title or an idea file name."
        }
    }
}

// The table of subjects, the table of aliases and the change records. The store keeps the state,
// so no replica holds it in memory. An alias names one subject, as its primary key does.
interface SubjectStore {
    fun subjectOf(alias: Alias): String?

    fun isLive(subjectKey: String): Boolean

    fun insertSubject(subjectKey: String)

    fun linkAlias(
        alias: Alias,
        subjectKey: String,
    )

    fun recordChange(
        subjectKey: String,
        kind: ChangeKind,
        fields: Map<String, String>,
    )
}

class AliasConflictException(message: String) : RuntimeException(message)

// Returns the key of the live subject that an observation names, and mints one only when none is
// live. A key is never handed out twice: a dropped subject is not live, so its key is not returned.
class AliasResolver(
    private val store: SubjectStore,
    private val mintUlid: () -> String = ::newUlid,
) {
    fun resolve(observation: Observation): String {
        val known = observation.aliases.distinct().associateWith { store.subjectOf(it) }
        val live = known.values.filterNotNull().distinct().filter { store.isLive(it) }
        if (live.size > 1) {
            throw AliasConflictException(
                "The aliases of this observation name ${live.size} live subjects: ${live.joinToString()}. " +
                    "Drop the subject that is no longer observed with AliasResolver.drop, then resolve again."
            )
        }
        val key = live.singleOrNull() ?: mint(observation)
        // An alias that already names a subject, live or dropped, is not moved: its row stays put.
        known.forEach { (alias, subjectKey) -> if (subjectKey == null) store.linkAlias(alias, key) }
        return key
    }

    fun drop(subjectKey: String) {
        require(store.isLive(subjectKey)) {
            "No live subject has the key $subjectKey, so it cannot be dropped. " +
                "Resolve an observation to get the key of a live subject."
        }
        store.recordChange(subjectKey, ChangeKind.DROPPED, emptyMap())
    }

    private fun mint(observation: Observation): String {
        val key = "${observation.service}:${observation.kind.wire}:${mintUlid()}"
        store.insertSubject(key)
        val fields = observation.splitFrom?.let { mapOf(SPLIT_FROM to it) }.orEmpty()
        store.recordChange(key, ChangeKind.CREATED, fields)
        return key
    }

    private companion object {
        const val SPLIT_FROM = "splitFrom"
    }
}

private const val CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
private const val ULID_LENGTH = 26
private const val BITS_PER_CHAR = 5
private const val CHAR_MASK = 0x1F
private const val TIME_BYTES = 6
private const val RANDOM_BYTES = 10

private fun newUlid(): String = ulidOf(System.currentTimeMillis(), SecureRandom())

// A ULID: 48 bits of milliseconds, then 80 random bits, written in Crockford base32.
internal fun ulidOf(
    epochMillis: Long,
    random: SecureRandom,
): String {
    val time = ByteBuffer.allocate(Long.SIZE_BYTES).putLong(epochMillis).array()
    val timeBytes = time.copyOfRange(Long.SIZE_BYTES - TIME_BYTES, Long.SIZE_BYTES)
    val entropy = ByteArray(RANDOM_BYTES).also(random::nextBytes)
    val value = BigInteger(1, timeBytes + entropy)
    return String(
        CharArray(ULID_LENGTH) { index ->
            val shift = BITS_PER_CHAR * (ULID_LENGTH - 1 - index)
            CROCKFORD[value.shiftRight(shift).toInt() and CHAR_MASK]
        }
    )
}

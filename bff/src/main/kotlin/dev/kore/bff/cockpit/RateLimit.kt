package dev.kore.bff.cockpit

import javax.sql.DataSource
import org.jdbi.v3.core.Jdbi

private const val POSTS_PER_MINUTE = 60L
private const val MINUTE_MILLIS = 60_000L

private const val COUNT_POST =
    """
    INSERT INTO ingest_rate (credential, minute, posts)
    VALUES (:credential, :minute, 1)
    ON CONFLICT (credential, minute) DO UPDATE SET posts = ingest_rate.posts + 1
    RETURNING posts
    """

sealed interface RateDecision {
    data object Admitted : RateDecision

    data object Refused : RateDecision {
        const val HTTP_STATUS: Int = 429
    }
}

// Admits at most sixty posts a minute from each credential. The count is a fixed one-minute window
// kept in the database, so every replica sharing it counts the same posts.
class RateLimit(
    private val jdbi: Jdbi,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    constructor(
        dataSource: DataSource,
        clock: () -> Long = System::currentTimeMillis,
    ) : this(Jdbi.create(dataSource), clock)

    fun admit(credential: String): RateDecision {
        val minute = clock() / MINUTE_MILLIS
        val posts =
            jdbi.withHandle<Long, RuntimeException> { handle ->
                handle
                    .createQuery(COUNT_POST)
                    .bind("credential", credential)
                    .bind("minute", minute)
                    .mapTo(Long::class.javaObjectType)
                    .one()
            }
        return if (posts <= POSTS_PER_MINUTE) RateDecision.Admitted else RateDecision.Refused
    }
}

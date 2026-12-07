package dev.kore.bff.session

import java.sql.Connection
import java.sql.SQLException
import javax.sql.DataSource
import org.springframework.beans.factory.InitializingBean

class SessionSchema(private val dataSource: DataSource) : InitializingBean {
    override fun afterPropertiesSet() = create()

    fun create() {
        dataSource.connection.use { connection ->
            val autoCommit = connection.autoCommit
            connection.autoCommit = false
            var committed = false
            try {
                connection.createStatement().use { statement ->
                    if (isPostgreSql(connection)) statement.execute(LOCK)
                    STATEMENTS.forEach { statement.execute(it) }
                }
                connection.commit()
                committed = true
            } catch (failure: SQLException) {
                throw IllegalStateException(
                    "could not create the session tables in the session database: ${failure.message}; check SPRING_DATASOURCE_URL reaches the claimed database and its user may create tables",
                    failure,
                )
            } finally {
                if (!committed) connection.rollback()
                connection.autoCommit = autoCommit
            }
        }
    }

    private fun isPostgreSql(connection: Connection): Boolean =
        connection.metaData.databaseProductName == "PostgreSQL"

    companion object {
        const val LOCK = "SELECT pg_advisory_xact_lock(1841)"

        val STATEMENTS: List<String> =
            listOf(
                """
                CREATE TABLE IF NOT EXISTS SPRING_SESSION (
                    PRIMARY_ID CHAR(36) NOT NULL,
                    SESSION_ID CHAR(36) NOT NULL,
                    CREATION_TIME BIGINT NOT NULL,
                    LAST_ACCESS_TIME BIGINT NOT NULL,
                    MAX_INACTIVE_INTERVAL INT NOT NULL,
                    EXPIRY_TIME BIGINT NOT NULL,
                    PRINCIPAL_NAME VARCHAR(100),
                    CONSTRAINT SPRING_SESSION_PK PRIMARY KEY (PRIMARY_ID)
                )
                """
                    .trimIndent(),
                "CREATE UNIQUE INDEX IF NOT EXISTS SPRING_SESSION_IX1 ON SPRING_SESSION (SESSION_ID)",
                "CREATE INDEX IF NOT EXISTS SPRING_SESSION_IX2 ON SPRING_SESSION (EXPIRY_TIME)",
                "CREATE INDEX IF NOT EXISTS SPRING_SESSION_IX3 ON SPRING_SESSION (PRINCIPAL_NAME)",
                """
                CREATE TABLE IF NOT EXISTS SPRING_SESSION_ATTRIBUTES (
                    SESSION_PRIMARY_ID CHAR(36) NOT NULL,
                    ATTRIBUTE_NAME VARCHAR(200) NOT NULL,
                    ATTRIBUTE_BYTES BYTEA NOT NULL,
                    CONSTRAINT SPRING_SESSION_ATTRIBUTES_PK PRIMARY KEY (SESSION_PRIMARY_ID, ATTRIBUTE_NAME),
                    CONSTRAINT SPRING_SESSION_ATTRIBUTES_FK FOREIGN KEY (SESSION_PRIMARY_ID)
                        REFERENCES SPRING_SESSION (PRIMARY_ID) ON DELETE CASCADE
                )
                """
                    .trimIndent(),
            )
    }
}

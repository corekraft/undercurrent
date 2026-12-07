# undercurrent
A live shared board, built by the Kore factory and run on kore-vps as the platform's canary tenant

## BFF

The BFF in `bff/` is a Kotlin Spring Boot service. It follows the Kotlin BFF template of corekraft/kore at `templates/kotlin-bff`, which holds the build file, the pinned versions and the sample tests. `scripts/check.sh` and `scripts/full.sh` run its tests with the Gradle wrapper when `bff/` exists.

The BFF differs from the template in one place: its session tables are made by Flyway migrations in `migrations/`, and the app never migrates at start. To run the migrations against a local PostgreSQL, start one, set `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` and `PGSSLMODE`, run `./gradlew migrate` in `bff/`, then start the app.

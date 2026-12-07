# undercurrent
A live shared board, built by the Kore factory and run on kore-vps as the platform's canary tenant

## BFF

The BFF in `bff/` is a Kotlin Spring Boot service. It follows the Kotlin BFF template of corekraft/kore at `templates/kotlin-bff`, which holds the build file, the pinned versions and the sample tests. `scripts/check.sh` and `scripts/full.sh` run its tests with the Gradle wrapper when `bff/` exists.

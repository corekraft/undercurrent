#!/usr/bin/env bash
# Runs the previous release's own database tests on the head's migrations.
# The N-1 check runs this step. It checks out N1_BASE_COMMIT in a temporary folder,
# replaces that folder's migrations with the head's, and runs the base's database tests.
# Those tests start their own PostgreSQL with Testcontainers and do not read DATABASE_URL.
set -euo pipefail

fail() {
  echo "$1" >&2
  exit 1
}

base=${N1_BASE_COMMIT:-}
if [ -z "$base" ]; then
  fail "N1_BASE_COMMIT is not set; the N-1 check names the base commit in it"
fi

head_root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

git -C "$head_root" archive "$base" | tar -x -C "$work"
rm -rf "$work/migrations"
cp -R "$head_root/migrations" "$work/migrations"

# A database test is a test class whose file names PostgresForTests.
arguments=()
while IFS= read -r file; do
  package=$(sed -n 's/^package //p' "$work/bff/$file" | head -n 1)
  arguments+=(--tests "$package.$(basename "$file" .kt)")
done < <(cd "$work/bff" && grep -rl --include='*Test.kt' 'PostgresForTests' src/test | sort)

if [ "${#arguments[@]}" -eq 0 ]; then
  fail "the base $base has no database test to run; its tests must start PostgreSQL through PostgresForTests"
fi

# The base test that records its history asserts three applied migrations. The head adds
# three, so that one count changes. Kotest reads a regex from kotest.filter.tests; it
# excludes that one test by name and keeps every other. JAVA_TOOL_OPTIONS hands it to the
# test JVM, and the regex has no spaces so the option is not split.
cd "$work/bff"
JAVA_TOOL_OPTIONS='-Dkotest.filter.tests=^(?!.*records.its.history.in.schema_migrations).*$' ./gradlew --no-daemon test "${arguments[@]}"

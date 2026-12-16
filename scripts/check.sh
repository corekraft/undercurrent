#!/bin/sh
set -eu

# CI sets KORE_DIR to the kore checkout at the pinned commit. Its CLI runs the safety-pattern rule
# that the rule tests and the pull request check use. --ignore-scripts skips kore's husky hooks.
if [ -n "${KORE_DIR:-}" ]; then
  npm --prefix "$KORE_DIR/tools/kore" ci --ignore-scripts || exit 1
  npm --prefix "$KORE_DIR/tools/kore" run build || exit 1
fi

if [ -d tests ]; then
  node --test tests/*.test.mjs || exit 1
fi

# CI sets PR_HEAD_SHA only for a pull request, so a push to main skips this check.
if [ -n "${PR_HEAD_SHA:-}" ]; then
  node "$(dirname "$0")/check-pr-pattern.mjs" || exit 1
fi

if [ -d schema ]; then
  node --test schema/*.test.mjs || exit 1
fi

node --test "$(dirname "$0")/check-workflow-pins.test.mjs" || exit 1
node --test "$(dirname "$0")/check-built-page.test.mjs" || exit 1

if [ -d migrations ]; then
  for migration in migrations/*.sql; do
    case "$migration" in
      migrations/V1__create_session_tables.sql)
        npx --yes squawk-cli@2.75.0 --exclude require-timeout-settings,ban-char-field,prefer-bigint-over-int,prefer-text-field "$migration" || exit 1
        ;;
      *)
        npx --yes squawk-cli@2.75.0 --exclude require-timeout-settings "$migration" || exit 1
        ;;
    esac
  done
fi

if [ -d bff ]; then
  (cd bff && ./gradlew --no-daemon check) || exit 1
fi

if [ -f frontend/package.json ]; then
  (cd frontend && npm ci && npm run typecheck && npm run lint && npm test && npm run build) || exit 1
  node "$(dirname "$0")/check-built-page.mjs" frontend/dist || exit 1
fi

if [ ! -d bff ] && [ ! -d frontend ]; then
  echo "no tests yet"
fi

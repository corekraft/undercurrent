#!/bin/sh
set -eu

if [ -d tests ]; then
  node --test tests/*.test.mjs || exit 1
fi

if [ -d bff ]; then
  (cd bff && ./gradlew --no-daemon test) || exit 1
fi

if [ ! -d bff ] && [ ! -d frontend ]; then
  echo "no tests yet"
fi

#!/usr/bin/env bash
set -euo pipefail

# Reuse the hardened disposable PostgreSQL wrapper. The opt-in flag adds 0016
# only after the established 0001–0014 prerequisite sequence has completed.
project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
POSTGRES_SKIP_EXERCISE_TEST=1 \
  bash "$project_root/scripts/validate-past-workout-proposal-postgres.sh"

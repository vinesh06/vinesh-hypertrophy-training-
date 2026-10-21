#!/usr/bin/env bash
set -euo pipefail

# Runs the historical-workout proposal harness only against a PostgreSQL
# container created for this invocation. It never reads Supabase configuration
# or project credentials, and it deliberately does not use the local stack.
project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
container_name="vinesh-past-workout-validation-$(date +%s)-$$-${RANDOM}"
database_name="past_workout_validation_$(date +%s)_$$_${RANDOM}"
image="postgres:16-alpine"
startup_timeout_seconds=60
cleanup_wait_seconds=5
startup_requested=0
startup_pid=""
startup_log=""

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "Docker is unavailable. Start Docker Desktop before running the disposable historical-workout validation." >&2
  exit 1
fi
if ! command -v psql >/dev/null 2>&1; then
  echo "psql is required by the disposable historical-workout validation." >&2
  exit 1
fi
if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate temporary validation credentials." >&2
  exit 1
fi
temporary_password="$(openssl rand -hex 24)"
invocation_token="$(openssl rand -hex 24)"
startup_log="$(mktemp)"

echo "Starting isolated PostgreSQL validation container ${container_name} with disposable database ${database_name}."

stop_startup() {
  if [[ -n "$startup_pid" ]] && kill -0 "$startup_pid" 2>/dev/null; then
    kill -TERM "$startup_pid" 2>/dev/null || true
    for _ in $(seq 1 50); do
      kill -0 "$startup_pid" 2>/dev/null || break
      sleep 0.1
    done
    if kill -0 "$startup_pid" 2>/dev/null; then
      kill -KILL "$startup_pid" 2>/dev/null || true
    fi
  fi
  if [[ -n "$startup_pid" ]]; then
    wait "$startup_pid" 2>/dev/null || true
    startup_pid=""
  fi
}

cleanup() {
  local container_token
  stop_startup
  if [[ "$startup_requested" == "1" ]]; then
    # docker run may have reached the daemon immediately before an interrupt.
    # Poll only for this invocation's label, never merely for its generated name.
    for _ in $(seq 1 $((cleanup_wait_seconds * 10))); do
      container_token="$(docker inspect --format '{{ index .Config.Labels "com.vinesh-hypertrophy-training.validation-token" }}' "$container_name" 2>/dev/null || true)"
      if [[ "$container_token" == "$invocation_token" ]]; then
        docker rm -f "$container_name" >/dev/null 2>&1 || true
        break
      fi
      sleep 0.1
    done
  fi
  if [[ -n "$startup_log" ]]; then
    rm -f "$startup_log"
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Bind Docker's dynamically selected host port to loopback only. No volumes,
# Docker socket, fixed ports, or existing database resources are shared.
startup_requested=1
docker run --detach --rm --name "$container_name" \
  --label "com.vinesh-hypertrophy-training.validation-token=${invocation_token}" \
  --publish 127.0.0.1::5432 \
  --env POSTGRES_PASSWORD="$temporary_password" \
  "$image" >"$startup_log" 2>&1 &
startup_pid=$!
startup_deadline=$((SECONDS + startup_timeout_seconds))
while kill -0 "$startup_pid" 2>/dev/null; do
  if (( SECONDS >= startup_deadline )); then
    stop_startup
    echo "Timed out after ${startup_timeout_seconds} seconds while starting the disposable PostgreSQL container." >&2
    exit 1
  fi
  sleep 0.1
done
if ! wait "$startup_pid"; then
  startup_pid=""
  cat "$startup_log" >&2
  echo "Could not start the disposable PostgreSQL container." >&2
  exit 1
fi
startup_pid=""

for _ in $(seq 1 60); do
  if docker exec "$container_name" psql -v ON_ERROR_STOP=1 -U postgres -d postgres -tAc 'select 1' >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

if ! docker exec "$container_name" psql -v ON_ERROR_STOP=1 -U postgres -d postgres -tAc 'select 1' >/dev/null 2>&1; then
  echo "Disposable PostgreSQL container did not become ready within 60 seconds." >&2
  exit 1
fi

if ! docker exec "$container_name" createdb -U postgres "$database_name"; then
  echo "Could not create the disposable historical-workout validation database." >&2
  exit 1
fi

port_binding="$(docker port "$container_name" 5432/tcp)"
case "$port_binding" in
  127.0.0.1:[0-9]*) host_port="${port_binding#127.0.0.1:}" ;;
  *)
    echo "Disposable PostgreSQL container did not receive an exclusive loopback port." >&2
    exit 1
    ;;
esac

if [[ ! "$host_port" =~ ^[0-9]+$ ]]; then
  echo "Disposable PostgreSQL container returned an invalid loopback port." >&2
  exit 1
fi

POSTGRES_PAST_WORKOUT_TEST_DISPOSABLE=1 \
POSTGRES_PAST_WORKOUT_TEST_URL="postgresql://postgres:${temporary_password}@127.0.0.1:${host_port}/${database_name}" \
POSTGRES_SKIP_EXERCISE_TEST="${POSTGRES_SKIP_EXERCISE_TEST:-}" \
  bash "$project_root/scripts/validate-past-workout-proposal-local-postgres.sh"

echo "Historical-workout proposal validation passed in an isolated disposable PostgreSQL container."

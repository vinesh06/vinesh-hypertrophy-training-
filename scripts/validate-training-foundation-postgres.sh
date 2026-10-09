#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
container_name="vinesh-training-foundation-validation-$$"
image="${POSTGRES_VALIDATION_IMAGE:-postgres:16-alpine}"

if ! docker info >/dev/null 2>&1; then
  echo "Docker is unavailable. Start Docker Desktop, then rerun npm run validate:training-foundation:postgres." >&2
  exit 1
fi

cleanup() {
  docker rm -f "$container_name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run --detach --rm --name "$container_name" \
  --env POSTGRES_PASSWORD=validation \
  --env POSTGRES_DB=validation \
  "$image" >/dev/null

for _ in $(seq 1 60); do
  if docker exec "$container_name" pg_isready -U postgres -d validation >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

if ! docker exec "$container_name" pg_isready -U postgres -d validation >/dev/null 2>&1; then
  echo "Disposable PostgreSQL container did not become ready." >&2
  exit 1
fi

run_sql() {
  docker exec -i "$container_name" psql -v ON_ERROR_STOP=1 -U postgres -d validation
}

run_sql < "$project_root/scripts/postgres-validation-bootstrap.sql"
for migration in "$project_root"/supabase/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  run_sql < "$migration"
done
run_sql < "$project_root/scripts/postgres-validation-grants.sql"
run_sql < "$project_root/scripts/postgres-validation-tests.sql"

echo "PostgreSQL validation passed in disposable container: $container_name"

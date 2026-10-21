#!/usr/bin/env bash
set -euo pipefail

# This runner intentionally requires a caller-created disposable local database.
# It refuses non-loopback hosts and never reads project/production credentials.
project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
: "${POSTGRES_PAST_WORKOUT_TEST_URL:?Set a disposable local PostgreSQL URL.}"
if [[ "${POSTGRES_PAST_WORKOUT_TEST_DISPOSABLE:-}" != "1" ]]; then
  echo "Set POSTGRES_PAST_WORKOUT_TEST_DISPOSABLE=1 only for a disposable local database." >&2
  exit 1
fi
target="$(node -e "const url = new URL(process.argv[1]); process.stdout.write(url.hostname + '\\n' + url.pathname.slice(1))" "$POSTGRES_PAST_WORKOUT_TEST_URL")"
host="${target%%$'\n'*}"
database="${target#*$'\n'}"
case "$host" in
  localhost|127.0.0.1|::1) ;;
  *) echo "Refusing non-local PostgreSQL host: $host" >&2; exit 1 ;;
esac
case "$database" in
  past_workout_validation_*) ;;
  *) echo "Refusing database without the disposable past_workout_validation_ prefix." >&2; exit 1 ;;
esac
command -v psql >/dev/null 2>&1 || { echo "psql is required for the local disposable PostgreSQL runner." >&2; exit 1; }

# The runner applies non-idempotent historical migrations. A prefixed name and
# explicit opt-in are not enough: refuse any database which is not pristine so
# a failed run cannot be mistaken for a reusable test target.
fresh_database="$(psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -qAt -v ON_ERROR_STOP=1 -c "
  select case when
    to_regnamespace('auth') is null
    and not exists (select 1 from pg_class relation join pg_namespace namespace on namespace.oid = relation.relnamespace where namespace.nspname = 'public')
    and not exists (select 1 from pg_type type join pg_namespace namespace on namespace.oid = type.typnamespace where namespace.nspname = 'public' and type.typtype in ('b', 'c', 'd', 'e', 'r', 'm', 'p'))
    and not exists (select 1 from pg_proc function join pg_namespace namespace on namespace.oid = function.pronamespace where namespace.nspname = 'public')
  then 'fresh' else 'not-fresh' end
")"
if [[ "$fresh_database" != "fresh" ]]; then
  echo "Refusing a non-fresh disposable database. Create a new past_workout_validation_ database instead of rerunning a partial migration." >&2
  exit 1
fi

run_sql() {
  psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -v ON_ERROR_STOP=1
}

run_sql < "$project_root/scripts/postgres-validation-bootstrap.sql"
# Pin the exact prerequisite set. 0011 is an explicit proposal dependency of
# 0012: it adds the immutable original-exercise fields that this proposal's
# historical inserts must populate. The applied 0014 forward delta then replaces that historical RPC so
# V2 snapshots remain immutable. Do not silently include later migrations.
prerequisite_migrations=(
  0001_hypertrophy_foundation.sql
  0002_session_program_ownership.sql
  0003_workout_engine.sql
  0004_history_progress_analytics.sql
  0005_add_direct_abdominal_training.sql
  0006_program_equipment_and_traps.sql
  0007_muscle_progress.sql
  0008_body_measurements.sql
  0009_athlete_profile.sql
  0010_training_rebuild_foundation.sql
)
for migration in "${prerequisite_migrations[@]}"; do
  run_sql < "$project_root/supabase/migrations/$migration"
done
run_sql < "$project_root/scripts/postgres-validation-grants.sql"
run_sql < "$project_root/scripts/postgres-validation-tests.sql"
run_sql < "$project_root/supabase/proposals/0011_training_substitution_audit.sql"
run_sql < "$project_root/scripts/postgres-substitution-proposal-tests.sql"
run_sql < "$project_root/supabase/proposals/0012_historical_training_sessions.sql"
run_sql < "$project_root/supabase/proposals/0014_vinesh_hypertrophy_v2_forward.sql"
run_sql < "$project_root/scripts/postgres-past-workout-proposal-tests.sql"
if [[ "${POSTGRES_SKIP_EXERCISE_TEST:-}" == "1" ]]; then
  run_sql < "$project_root/supabase/proposals/0016_training_session_exercise_skips.sql"
  run_sql < "$project_root/scripts/postgres-skip-exercise-proposal-tests.sql"
fi

request_id="55555555-5555-5555-5555-555555555555"
worker_sql="$project_root/scripts/postgres-past-workout-concurrency-worker.sql"
output_one="$(mktemp)"
output_two="$(mktemp)"
first_pid=""
second_pid=""
lock_holder_pid=""
barrier_created=0
cleanup() {
  for pid in "$first_pid" "$second_pid" "$lock_holder_pid"; do
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  if [[ "$barrier_created" == "1" ]]; then
    psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -v ON_ERROR_STOP=1 -q \
      -c "drop table if exists public.past_workout_validation_barrier" >/dev/null 2>&1 || true
  fi
  rm -f "$output_one" "$output_two"
}
trap cleanup EXIT

existing_barrier="$(psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -qAt -v ON_ERROR_STOP=1 -c "select to_regclass('public.past_workout_validation_barrier')")"
if [[ -n "$existing_barrier" ]]; then
  echo "Refusing to reuse an existing concurrency-barrier table in the disposable database." >&2
  exit 1
fi
psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -v ON_ERROR_STOP=1 -q -c \
  "create table public.past_workout_validation_barrier (worker_id text primary key, state text not null check (state in ('ready', 'release', 'release_lock')), recorded_at timestamptz not null)" >/dev/null
barrier_created=1

run_worker() {
  psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -qAt -v ON_ERROR_STOP=1 -v request_id="$request_id" -v worker_id="$1" < "$worker_sql"
}

# Hold the exact request-ID lock in a dedicated third connection. After both
# workers announce readiness and are released, they must both block on this
# lock before it is released. pg_stat_activity then proves overlapping calls.
run_lock_holder() {
  psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -q -v ON_ERROR_STOP=1 -v request_id="$request_id" <<'SQL'
select pg_advisory_lock(hashtextextended('11111111-1111-1111-1111-111111111111:historical-request:' || :'request_id', 0));
insert into public.past_workout_validation_barrier (worker_id, state, recorded_at)
values ('lock-holder', 'ready', clock_timestamp());
do $$
declare v_deadline timestamptz := clock_timestamp() + interval '15 seconds';
begin
  loop
    if exists (
      select 1 from public.past_workout_validation_barrier
      where worker_id = 'coordinator-lock' and state = 'release_lock'
    ) then
      exit;
    end if;
    if clock_timestamp() >= v_deadline then
      raise exception 'Historical concurrency lock holder timed out waiting for release';
    end if;
    perform pg_sleep(0.05);
  end loop;
end;
$$;
select pg_advisory_unlock(hashtextextended('11111111-1111-1111-1111-111111111111:historical-request:' || :'request_id', 0));
SQL
}

run_lock_holder >/dev/null & lock_holder_pid=$!
lock_holder_ready=0
for _ in $(seq 1 150); do
  lock_holder_ready="$(psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -qAt -v ON_ERROR_STOP=1 -c "select count(*) from public.past_workout_validation_barrier where worker_id = 'lock-holder' and state = 'ready'")"
  [[ "$lock_holder_ready" == "1" ]] && break
  sleep 0.1
done
if [[ "$lock_holder_ready" != "1" ]]; then
  echo "Historical concurrency lock holder did not acquire the request-ID barrier lock." >&2
  exit 1
fi

run_worker one >"$output_one" & first_pid=$!
run_worker two >"$output_two" & second_pid=$!

ready_workers=0
for _ in $(seq 1 150); do
  ready_workers="$(psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -qAt -v ON_ERROR_STOP=1 -c "select count(*) from public.past_workout_validation_barrier where worker_id in ('one', 'two') and state = 'ready'")"
  [[ "$ready_workers" == "2" ]] && break
  sleep 0.1
done
if [[ "$ready_workers" != "2" ]]; then
  echo "Historical concurrency workers did not both reach the readiness barrier." >&2
  exit 1
fi
psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -v ON_ERROR_STOP=1 -q -c \
  "insert into public.past_workout_validation_barrier (worker_id, state, recorded_at) values ('coordinator', 'release', clock_timestamp())" >/dev/null

blocked_workers=0
for _ in $(seq 1 150); do
  blocked_workers="$(psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -qAt -v ON_ERROR_STOP=1 -c "select count(distinct application_name) from pg_stat_activity where application_name in ('past-workout-concurrency-worker-one', 'past-workout-concurrency-worker-two') and wait_event_type = 'Lock' and query like '%record_completed_training_session%'")"
  [[ "$blocked_workers" == "2" ]] && break
  sleep 0.1
done
if [[ "$blocked_workers" != "2" ]]; then
  echo "Historical concurrency workers did not both block on the request-ID lock." >&2
  exit 1
fi
psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -v ON_ERROR_STOP=1 -q -c \
  "insert into public.past_workout_validation_barrier (worker_id, state, recorded_at) values ('coordinator-lock', 'release_lock', clock_timestamp())" >/dev/null

wait "$first_pid"; first_pid=""
wait "$second_pid"; second_pid=""
wait "$lock_holder_pid"; lock_holder_pid=""

first_session_id="$(tr -d '[:space:]' < "$output_one")"
second_session_id="$(tr -d '[:space:]' < "$output_two")"
if [[ -z "$first_session_id" || "$first_session_id" != "$second_session_id" ]]; then
  echo "Concurrent historical retries did not return the same session ID." >&2
  exit 1
fi
session_count="$(psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -qAt -v ON_ERROR_STOP=1 -c "select count(*) from public.training_sessions where historical_request_id = '$request_id'::uuid")"
if [[ "$session_count" != "1" ]]; then
  echo "Concurrent historical retries created $session_count sessions instead of one." >&2
  exit 1
fi
session_exercise_count="$(psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -qAt -v ON_ERROR_STOP=1 -c "select count(*) from public.training_session_exercises exercise join public.training_sessions session on session.id = exercise.training_session_id where session.historical_request_id = '$request_id'::uuid")"
set_log_count="$(psql "$POSTGRES_PAST_WORKOUT_TEST_URL" -qAt -v ON_ERROR_STOP=1 -c "select count(*) from public.training_set_logs log join public.training_session_exercises exercise on exercise.id = log.training_session_exercise_id join public.training_sessions session on session.id = exercise.training_session_id where session.historical_request_id = '$request_id'::uuid")"
if [[ "$session_exercise_count" != "1" || "$set_log_count" != "1" ]]; then
  echo "Concurrent historical retries did not persist exactly one exercise and one set." >&2
  exit 1
fi

echo "Historical-workout proposal validation passed against the caller-provided disposable local PostgreSQL database."

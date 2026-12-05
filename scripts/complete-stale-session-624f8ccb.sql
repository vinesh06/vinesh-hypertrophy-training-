-- Closes exactly one real stale session:
--   training_sessions.id = '624f8ccb-6637-4bf2-ac9d-e15a09c112b8'
--   (expected: Lower A, scheduled_for 2026-11-03, 16 training_set_logs)
--
-- This session has real logged sets and should be KEPT, not deleted.
--
-- History, Progress, and training_muscle_volume all read chronology from
-- coalesce(occurred_on, scheduled_for) (public.training_completed_sessions /
-- training_muscle_volume / training_exercise_history, proposal 0012) - NEVER
-- from completed_at. occurred_on is only set for back-dated historical
-- entries; this is an ordinary live session, so occurred_on is already null
-- and its chronology date is simply scheduled_for = 2026-11-03, permanently,
-- regardless of what completed_at ends up being. Nothing below can change
-- what date this workout appears under.
--
-- =============================================================================
-- OPTION A — the normal RPC. Checked directly against production: this would
-- currently FAIL. complete_training_session() requires every non-skipped
-- exercise to have working_sets_logged >= target_sets; this session's Cable
-- Crunch has only 2 of 3 required working sets logged (every other exercise
-- meets its target). Calling it today would raise exactly:
--   'Complete or explicitly skip every exercise before finishing this workout'
-- and change nothing. If you log that one more real Cable Crunch set first,
-- select complete_training_session('624f8ccb-6637-4bf2-ac9d-e15a09c112b8');
-- would then succeed and set completed_at = now() (the real wall-clock time
-- at the moment you call it - a month after the workout actually happened,
-- since it is 2026-12 now). That is a valid option if you'd rather log the
-- missing set than backdate completed_at by hand.
--
-- OPTION B — below. A guarded direct UPDATE that sets completed_at to a
-- plausible time instead of "now" a month later: last_set_logged_at + 2
-- minutes (a reasonable "finished shortly after the last set" estimate),
-- computed from the data itself, not hardcoded.
--
-- Triggers/constraints checked for this UPDATE:
--   - check (completed_at is null or completed_at >= started_at) on
--     training_sessions - the computed value is checked against this below
--     before the UPDATE runs, as well as being enforced by the table itself.
--   - training_sessions_updated_at (BEFORE UPDATE) only bumps updated_at -
--     harmless.
--   - training_sessions_one_active_slot_idx (UNIQUE, partial, WHERE
--     completed_at IS NULL) - this row simply leaves that partial index once
--     completed_at is non-null; no conflict.
--   - Proposal 0012 revoked INSERT/UPDATE/DELETE on training_sessions from
--     public, anon, authenticated - this blocks the app's own roles, not a
--     human running this via the SQL editor as postgres.
--   - No trigger validates training_session_exercises here; this UPDATE
--     touches only training_sessions, so the "immutable once sets exist"
--     trigger (training_session_exercises, BEFORE INSERT OR UPDATE) never
--     fires.
--
-- Run the SELECT first. Nothing here has been run against production.

-- =============================================================================
-- STEP 1 — Preview. Expected: Lower A / 2026-11-03 / 16 set logs, and the
-- exact completed_at this script would set.
-- =============================================================================
select
  s.id as session_id,
  slot.name as slot_name,
  s.scheduled_for,
  s.started_at,
  s.completed_at as current_completed_at,
  (select count(*) from training_set_logs sl
     join training_session_exercises se on se.id = sl.training_session_exercise_id
     where se.training_session_id = s.id) as set_logs_count,
  (select max(sl.created_at) from training_set_logs sl
     join training_session_exercises se on se.id = sl.training_session_exercise_id
     where se.training_session_id = s.id) as last_set_logged_at,
  (select max(sl.created_at) from training_set_logs sl
     join training_session_exercises se on se.id = sl.training_session_exercise_id
     where se.training_session_id = s.id) + interval '2 minutes' as proposed_completed_at
from training_sessions s
join training_program_slots slot on slot.id = s.training_slot_id
where s.id = '624f8ccb-6637-4bf2-ac9d-e15a09c112b8';

-- Per-exercise detail, to see exactly why Option A fails today.
select
  se.exercise_name_snapshot, se.target_sets, se.skipped_at,
  (select count(*) from training_set_logs sl where sl.training_session_exercise_id = se.id and sl.set_kind = 'working') as working_sets_logged
from training_session_exercises se
where se.training_session_id = '624f8ccb-6637-4bf2-ac9d-e15a09c112b8'
order by se.order_index;

-- =============================================================================
-- STEP 2 — Option B: the guarded direct UPDATE, wrapped in a transaction.
-- =============================================================================
begin;

do $$
declare
  v_session_id uuid := '624f8ccb-6637-4bf2-ac9d-e15a09c112b8';
  v_slot_name text;
  v_scheduled_for date;
  v_started_at timestamptz;
  v_current_completed_at timestamptz;
  v_set_log_count integer;
  v_proposed_completed_at timestamptz;
  v_updated_count integer;
  v_result_completed_at timestamptz;
begin
  select slot.name, s.scheduled_for, s.started_at, s.completed_at
    into v_slot_name, v_scheduled_for, v_started_at, v_current_completed_at
  from training_sessions s
  join training_program_slots slot on slot.id = s.training_slot_id
  where s.id = v_session_id;

  if v_slot_name is null then
    raise exception 'Session % does not exist. Nothing to update.', v_session_id;
  end if;
  if v_slot_name <> 'Lower A' or v_scheduled_for <> date '2026-11-03' then
    raise exception 'Session % does not match the expected Lower A / 2026-11-03 target (found % / %). Aborting without changing anything.', v_session_id, v_slot_name, v_scheduled_for;
  end if;
  if v_current_completed_at is not null then
    raise exception 'Session % is already completed (completed_at = %). Aborting without changing anything.', v_session_id, v_current_completed_at;
  end if;

  select count(*) into v_set_log_count
  from training_set_logs sl
  join training_session_exercises se on se.id = sl.training_session_exercise_id
  where se.training_session_id = v_session_id;
  if v_set_log_count <> 16 then
    raise exception 'Expected 16 set logs on session % but found %. This no longer looks like the expected session - aborting without changing anything.', v_session_id, v_set_log_count;
  end if;

  select max(sl.created_at) + interval '2 minutes' into v_proposed_completed_at
  from training_set_logs sl
  join training_session_exercises se on se.id = sl.training_session_exercise_id
  where se.training_session_id = v_session_id;

  if v_proposed_completed_at < v_started_at then
    raise exception 'Computed completed_at (%) would be before started_at (%) - aborting without changing anything.', v_proposed_completed_at, v_started_at;
  end if;

  update training_sessions
  set completed_at = v_proposed_completed_at
  where id = v_session_id and completed_at is null
  returning completed_at into v_result_completed_at;
  get diagnostics v_updated_count = row_count;

  if v_updated_count <> 1 then
    raise exception 'Expected to update exactly 1 training_sessions row, updated %', v_updated_count;
  end if;
  if v_result_completed_at is distinct from v_proposed_completed_at then
    raise exception 'completed_at mismatch after update: expected %, got %', v_proposed_completed_at, v_result_completed_at;
  end if;

  raise notice 'Session % completed_at set to % (scheduled_for % is untouched and remains the chronology date History/Progress/muscle volume use).',
    v_session_id, v_result_completed_at, v_scheduled_for;
end $$;

select id, scheduled_for, started_at, completed_at
from training_sessions
where id = '624f8ccb-6637-4bf2-ac9d-e15a09c112b8';
-- Expected: completed_at now set, non-null; scheduled_for unchanged (2026-11-03).

commit;
-- To abandon instead of committing, run `rollback;` in place of `commit;` above.

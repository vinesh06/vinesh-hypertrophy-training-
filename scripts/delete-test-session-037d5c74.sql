-- Deletes exactly one test session and its dependent rows:
--   training_sessions.id = '037d5c74-705d-4f17-8c03-091886f412f6'
--   (expected: Specialization slot, scheduled_for 2026-12-05)
--
-- Schema facts checked before writing this (supabase/migrations/0010_training_rebuild_foundation.sql):
--   - training_session_exercises.training_session_id references training_sessions(id) ON DELETE CASCADE
--   - training_set_logs.training_session_exercise_id references training_session_exercises(id) ON DELETE CASCADE
--   So deleting the training_sessions row alone WOULD cascade-delete both
--   child tables automatically. This script still deletes explicitly,
--   child-first, so each table's row count is individually verified rather
--   than trusted to cascade.
--   - The "immutable once sets exist" trigger
--     (validate_training_session_exercise, training_session_exercise_matches_slot)
--     fires `before insert or update` only - never `before delete`. It
--     cannot block or interfere with this deletion.
--
-- Run the SELECT section first and read it. Only then run the transaction.
-- Nothing here has been run against production.

-- =============================================================================
-- STEP 1 — Preview: exactly what will be deleted, with counts and full rows.
-- Run this first. If the slot name or date look wrong, STOP.
-- =============================================================================
select
  s.id as session_id,
  slot.name as slot_name,
  s.scheduled_for,
  s.started_at,
  s.completed_at,
  (select count(*) from training_session_exercises se where se.training_session_id = s.id) as session_exercises_to_delete,
  (select count(*) from training_set_logs sl
     join training_session_exercises se on se.id = sl.training_session_exercise_id
     where se.training_session_id = s.id) as set_logs_to_delete
from training_sessions s
join training_program_slots slot on slot.id = s.training_slot_id
where s.id = '037d5c74-705d-4f17-8c03-091886f412f6';

-- Full row detail, for a human read before deleting.
select * from training_sessions where id = '037d5c74-705d-4f17-8c03-091886f412f6';
select * from training_session_exercises where training_session_id = '037d5c74-705d-4f17-8c03-091886f412f6';
select sl.*
from training_set_logs sl
join training_session_exercises se on se.id = sl.training_session_exercise_id
where se.training_session_id = '037d5c74-705d-4f17-8c03-091886f412f6';

-- =============================================================================
-- STEP 2 — The actual delete. Wrapped in a transaction; every row count is
-- captured before deleting and asserted against what was actually deleted.
-- Any mismatch raises and rolls back the whole transaction.
-- =============================================================================
begin;

do $$
declare
  v_session_id uuid := '037d5c74-705d-4f17-8c03-091886f412f6';
  v_slot_name text;
  v_scheduled_for date;
  v_expected_set_logs integer;
  v_expected_session_exercises integer;
  v_deleted_set_logs integer;
  v_deleted_session_exercises integer;
  v_deleted_sessions integer;
begin
  -- Guard: confirm the session still matches what you reviewed in step 1
  -- before deleting anything. Adjust or remove this check only if you
  -- deliberately changed targets.
  select slot.name, s.scheduled_for into v_slot_name, v_scheduled_for
  from training_sessions s
  join training_program_slots slot on slot.id = s.training_slot_id
  where s.id = v_session_id;

  if v_slot_name is null then
    raise exception 'Session % does not exist. Nothing to delete.', v_session_id;
  end if;
  if v_slot_name <> 'Specialization' or v_scheduled_for <> date '2026-12-05' then
    raise exception 'Session % does not match the expected Specialization / 2026-12-05 target (found % / %). Aborting without deleting anything.', v_session_id, v_slot_name, v_scheduled_for;
  end if;

  select count(*) into v_expected_session_exercises
  from training_session_exercises where training_session_id = v_session_id;

  select count(*) into v_expected_set_logs
  from training_set_logs sl
  join training_session_exercises se on se.id = sl.training_session_exercise_id
  where se.training_session_id = v_session_id;

  -- Child-first: set logs, then session exercises, then the session itself.
  delete from training_set_logs sl
  using training_session_exercises se
  where se.id = sl.training_session_exercise_id
    and se.training_session_id = v_session_id;
  get diagnostics v_deleted_set_logs = row_count;
  if v_deleted_set_logs <> v_expected_set_logs then
    raise exception 'training_set_logs delete count mismatch: expected %, deleted %', v_expected_set_logs, v_deleted_set_logs;
  end if;

  delete from training_session_exercises where training_session_id = v_session_id;
  get diagnostics v_deleted_session_exercises = row_count;
  if v_deleted_session_exercises <> v_expected_session_exercises then
    raise exception 'training_session_exercises delete count mismatch: expected %, deleted %', v_expected_session_exercises, v_deleted_session_exercises;
  end if;

  delete from training_sessions where id = v_session_id;
  get diagnostics v_deleted_sessions = row_count;
  if v_deleted_sessions <> 1 then
    raise exception 'Expected to delete exactly 1 training_sessions row, deleted %', v_deleted_sessions;
  end if;

  raise notice 'Deleted % training_set_logs, % training_session_exercises, % training_sessions row for session %.',
    v_deleted_set_logs, v_deleted_session_exercises, v_deleted_sessions, v_session_id;
end $$;

-- Review the NOTICE above and the verification query below before committing.
select
  (select count(*) from training_sessions where id = '037d5c74-705d-4f17-8c03-091886f412f6') as sessions_remaining,
  (select count(*) from training_session_exercises where training_session_id = '037d5c74-705d-4f17-8c03-091886f412f6') as session_exercises_remaining,
  (select count(*) from training_set_logs sl join training_session_exercises se on se.id = sl.training_session_exercise_id where se.training_session_id = '037d5c74-705d-4f17-8c03-091886f412f6') as set_logs_remaining;
-- Expected: 0, 0, 0 for all three.

commit;
-- To abandon instead of committing, run `rollback;` in place of `commit;` above.

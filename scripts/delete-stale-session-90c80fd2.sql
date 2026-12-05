-- Deletes exactly one stale, empty session and its (zero) dependent rows:
--   training_sessions.id = '90c80fd2-3175-48c9-8d67-ff8379b590d1'
--   (expected: Lower B, scheduled_for 2026-10-30, 0 training_set_logs)
--
-- Same cascade/trigger facts as scripts/delete-test-session-037d5c74.sql:
--   - training_session_exercises.training_session_id -> training_sessions ON DELETE CASCADE
--   - training_set_logs.training_session_exercise_id -> training_session_exercises ON DELETE CASCADE
--   - The "immutable once sets exist" trigger fires BEFORE INSERT OR UPDATE only,
--     never BEFORE DELETE. It cannot block this.
-- Deletes explicitly, child-first, rather than relying on cascade, so each
-- table's count is individually verified.
--
-- Run the SELECT first. Only then run the transaction.
-- Nothing here has been run against production.

-- =============================================================================
-- STEP 1 — Preview: exactly what will be deleted. Expected: 0 session
-- exercises' set logs (there should be 0 to begin with), some number of
-- training_session_exercises rows (one per prescribed exercise), 1 session.
-- If the slot name, date, or set-log count don't match, STOP.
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
where s.id = '90c80fd2-3175-48c9-8d67-ff8379b590d1';

select * from training_sessions where id = '90c80fd2-3175-48c9-8d67-ff8379b590d1';
select * from training_session_exercises where training_session_id = '90c80fd2-3175-48c9-8d67-ff8379b590d1';

-- =============================================================================
-- STEP 2 — The actual delete, wrapped in a transaction with a safety guard
-- and asserted counts.
-- =============================================================================
begin;

do $$
declare
  v_session_id uuid := '90c80fd2-3175-48c9-8d67-ff8379b590d1';
  v_slot_name text;
  v_scheduled_for date;
  v_set_log_count integer;
  v_expected_session_exercises integer;
  v_deleted_set_logs integer;
  v_deleted_session_exercises integer;
  v_deleted_sessions integer;
begin
  select slot.name, s.scheduled_for into v_slot_name, v_scheduled_for
  from training_sessions s
  join training_program_slots slot on slot.id = s.training_slot_id
  where s.id = v_session_id;

  if v_slot_name is null then
    raise exception 'Session % does not exist. Nothing to delete.', v_session_id;
  end if;
  if v_slot_name <> 'Lower B' or v_scheduled_for <> date '2026-10-30' then
    raise exception 'Session % does not match the expected Lower B / 2026-10-30 target (found % / %). Aborting without deleting anything.', v_session_id, v_slot_name, v_scheduled_for;
  end if;

  select count(*) into v_set_log_count
  from training_set_logs sl
  join training_session_exercises se on se.id = sl.training_session_exercise_id
  where se.training_session_id = v_session_id;
  if v_set_log_count <> 0 then
    raise exception 'Expected 0 set logs on session % but found %. This no longer looks like the empty stale session - aborting without deleting anything.', v_session_id, v_set_log_count;
  end if;

  select count(*) into v_expected_session_exercises
  from training_session_exercises where training_session_id = v_session_id;

  delete from training_set_logs sl
  using training_session_exercises se
  where se.id = sl.training_session_exercise_id
    and se.training_session_id = v_session_id;
  get diagnostics v_deleted_set_logs = row_count;
  if v_deleted_set_logs <> 0 then
    raise exception 'training_set_logs delete count mismatch: expected 0, deleted %', v_deleted_set_logs;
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

select
  (select count(*) from training_sessions where id = '90c80fd2-3175-48c9-8d67-ff8379b590d1') as sessions_remaining,
  (select count(*) from training_session_exercises where training_session_id = '90c80fd2-3175-48c9-8d67-ff8379b590d1') as session_exercises_remaining;
-- Expected: 0, 0.

commit;
-- To abandon instead of committing, run `rollback;` in place of `commit;` above.

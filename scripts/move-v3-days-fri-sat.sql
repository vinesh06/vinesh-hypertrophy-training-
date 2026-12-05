-- Schedule change for exactly one account's V3 programme:
--   user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
--   programme name = 'V3 – 12-Week Physique Lean Bulk'
--
-- Moves Day 4 (Shoulders + Arms) from Thursday to Friday, and Day 5
-- (Upper — Width + Chest) from Friday to Saturday. Day 1-3 and the two
-- rest days (Thursday, Sunday) are unaffected. Days 1-3 keep their
-- weekday (1/2/3); only Day 4 and Day 5's weekday columns change.
--
-- New target schedule:
--   Mon=1 Day 1, Tue=2 Day 2, Wed=3 Day 3, Thu=4 REST,
--   Fri=5 Day 4, Sat=6 Day 5, Sun=0 REST.
--
-- Schema facts checked before writing this:
--   - training_program_slots.weekday is smallint, check (weekday between 0 and 6),
--     unique (program_id, weekday) (supabase/migrations/0010_training_rebuild_foundation.sql).
--     0=Sunday .. 6=Saturday (confirmed against src/lib/training-calendar.ts's
--     weekdayIndexes and src/lib/training-rebuild-logic.mjs's buildRebuiltTrainingWeek
--     displayDays, both Sun=0..Sat=6 — same convention, no mismatch).
--   - Because of the unique(program_id, weekday) constraint, Day 5 (currently
--     weekday 5) MUST move to 6 before Day 4 (currently weekday 4) moves to 5 —
--     moving Day 4 first would collide with Day 5 still sitting at weekday 5.
--   - training_programme_cycle.mjs (12-week phase/deload resolution) is purely
--     date-based (program.start_date + elapsed days); it has no weekday
--     awareness at all, so this change cannot affect week/phase/deload
--     calculation.
--   - resolveScheduledTrainingSlot (src/lib/training-rebuild-logic.mjs) does a
--     plain `slots.find(slot => slot.weekday === weekday)` with no range
--     restriction — Saturday (6) works exactly like any other weekday for the
--     Workout page and 'Record a completed past workout' form (which lists
--     slots generically, with no day-of-week filtering at all).
--   - RLS on training_program_slots is "for all to authenticated ... using
--     (exists (... p.user_id = auth.uid()))" (migration 0010) — this blocks the
--     app's own authenticated role, not a human running this via the SQL
--     editor as postgres (superuser, bypasses RLS). No impersonation needed
--     for a plain UPDATE, unlike the SECURITY DEFINER installer RPCs.
--
-- Run the preview SELECT first. Only then run the transaction.
-- Nothing here has been run against production.

-- =============================================================================
-- STEP 1 — Preview: the V3 programme's 5 slots today, and confirm no open
-- session exists on it. Expect: weekday 1/2/3/4/5 = Day 1/2/3/4/5, in that
-- order, and open_sessions_on_this_programme = 0.
-- =============================================================================
select
  p.id as program_id,
  p.name as programme_name,
  p.is_active,
  slot.id as slot_id,
  slot.weekday,
  slot.name as slot_name
from training_programs p
join training_program_slots slot on slot.program_id = p.id
where p.user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
  and p.name = 'V3 – 12-Week Physique Lean Bulk'
order by slot.weekday;

select count(*) as open_sessions_on_this_programme
from training_sessions s
join training_program_slots slot on slot.id = s.training_slot_id
join training_programs p on p.id = slot.program_id
where p.user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
  and p.name = 'V3 – 12-Week Physique Lean Bulk'
  and s.completed_at is null;

-- =============================================================================
-- STEP 2 — The actual move, wrapped in a transaction with guards.
-- =============================================================================
begin;

do $$
declare
  v_user_id uuid := '4e4f6e00-1323-49f3-a23a-7b113bb41669';
  v_program_id uuid;
  v_is_active boolean;
  v_open_sessions integer;
  v_slot_count integer;
  v_mismatched_count integer;
  v_day4_slot_id uuid;
  v_day5_slot_id uuid;
  v_updated_count integer;
begin
  select id, is_active into v_program_id, v_is_active
  from training_programs
  where user_id = v_user_id and name = 'V3 – 12-Week Physique Lean Bulk';

  if v_program_id is null then
    raise exception 'No V3 programme found for user %. Nothing to change.', v_user_id;
  end if;

  -- Guard: abort if there is an open/in-progress session on this programme.
  select count(*) into v_open_sessions
  from training_sessions s
  join training_program_slots slot on slot.id = s.training_slot_id
  where slot.program_id = v_program_id and s.completed_at is null;
  if v_open_sessions > 0 then
    raise exception 'Programme % has % open session(s). Finish or abandon them before changing the schedule — aborting without changing anything.', v_program_id, v_open_sessions;
  end if;

  -- Guard: the 5 slots must be exactly the current, known state before
  -- touching anything — 5 rows, each at the expected weekday with the
  -- expected name. Any drift (manual edit, partial prior run, etc.) aborts.
  select count(*) into v_slot_count from training_program_slots where program_id = v_program_id;
  if v_slot_count <> 5 then
    raise exception 'Expected exactly 5 slots for programme % but found %. Aborting without changing anything.', v_program_id, v_slot_count;
  end if;

  select count(*) into v_mismatched_count
  from training_program_slots slot
  where slot.program_id = v_program_id
    and (slot.weekday, slot.name) not in (
      (1, 'Day 1 — Chest + Triceps'),
      (2, 'Day 2 — Back + Biceps'),
      (3, 'Day 3 — Legs + Arm Finisher'),
      (4, 'Day 4 — Shoulders + Arms'),
      (5, 'Day 5 — Upper (Width + Chest)')
    );
  if v_mismatched_count > 0 then
    raise exception 'Programme % slots are not in the expected Mon-Fri state (% row(s) do not match). Aborting without changing anything.', v_program_id, v_mismatched_count;
  end if;

  select id into v_day4_slot_id from training_program_slots where program_id = v_program_id and weekday = 4 and name = 'Day 4 — Shoulders + Arms';
  select id into v_day5_slot_id from training_program_slots where program_id = v_program_id and weekday = 5 and name = 'Day 5 — Upper (Width + Chest)';

  -- Day 5 first (Fri -> Sat), vacating weekday 5 before Day 4 claims it.
  -- Doing this in the other order would collide with Day 5 still sitting
  -- at weekday 5 (unique (program_id, weekday)).
  update training_program_slots set weekday = 6 where id = v_day5_slot_id;
  get diagnostics v_updated_count = row_count;
  if v_updated_count <> 1 then
    raise exception 'Expected to update exactly 1 row for Day 5, updated %', v_updated_count;
  end if;

  -- Then Day 4 (Thu -> Fri), now that weekday 5 is free.
  update training_program_slots set weekday = 5 where id = v_day4_slot_id;
  get diagnostics v_updated_count = row_count;
  if v_updated_count <> 1 then
    raise exception 'Expected to update exactly 1 row for Day 4, updated %', v_updated_count;
  end if;

  raise notice 'Moved Day 5 to Saturday (weekday 6) and Day 4 to Friday (weekday 5) for V3 programme % (user %).', v_program_id, v_user_id;
end $$;

select slot.weekday, slot.name
from training_program_slots slot
join training_programs p on p.id = slot.program_id
where p.user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
  and p.name = 'V3 – 12-Week Physique Lean Bulk'
order by slot.weekday;
-- Expected: 1 Day 1, 2 Day 2, 3 Day 3, 5 Day 4, 6 Day 5 (no row at 4 — that's the new rest day).

commit;
-- To abandon instead of committing, run `rollback;` in place of `commit;` above.

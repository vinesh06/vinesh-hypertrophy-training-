-- Reverses scripts/move-v3-days-fri-sat.sql for exactly one account:
--   user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
--   programme name = 'V3 – 12-Week Physique Lean Bulk'
--
-- Restores Day 4 to Thursday (weekday 4) and Day 5 to Friday (weekday 5).
-- Guarded: aborts unless it finds exactly the post-move state first (Day 4
-- at weekday 5, Day 5 at weekday 6), and unless there is no open session.
--
-- Order matters for the same unique(program_id, weekday) reason as the
-- forward script, just mirrored: Day 4 must move away from weekday 5
-- FIRST (5 -> 4) to vacate it, before Day 5 can move into weekday 5
-- (6 -> 5). Doing it in the other order would collide with Day 4 still
-- sitting at weekday 5.
--
-- Nothing here has been run against production.

-- =============================================================================
-- STEP 1 — Preview.
-- =============================================================================
select
  p.id as program_id,
  slot.id as slot_id,
  slot.weekday,
  slot.name as slot_name
from training_programs p
join training_program_slots slot on slot.program_id = p.id
where p.user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
  and p.name = 'V3 – 12-Week Physique Lean Bulk'
order by slot.weekday;

-- =============================================================================
-- STEP 2 — The actual rollback, wrapped in a transaction with guards.
-- =============================================================================
begin;

do $$
declare
  v_user_id uuid := '4e4f6e00-1323-49f3-a23a-7b113bb41669';
  v_program_id uuid;
  v_open_sessions integer;
  v_mismatched_count integer;
  v_day4_slot_id uuid;
  v_day5_slot_id uuid;
  v_updated_count integer;
begin
  select id into v_program_id
  from training_programs
  where user_id = v_user_id and name = 'V3 – 12-Week Physique Lean Bulk';

  if v_program_id is null then
    raise exception 'No V3 programme found for user %. Nothing to roll back.', v_user_id;
  end if;

  select count(*) into v_open_sessions
  from training_sessions s
  join training_program_slots slot on slot.id = s.training_slot_id
  where slot.program_id = v_program_id and s.completed_at is null;
  if v_open_sessions > 0 then
    raise exception 'Programme % has % open session(s). Finish or abandon them before changing the schedule — aborting without changing anything.', v_program_id, v_open_sessions;
  end if;

  select count(*) into v_mismatched_count
  from training_program_slots slot
  where slot.program_id = v_program_id
    and (slot.weekday, slot.name) not in (
      (1, 'Day 1 — Chest + Triceps'),
      (2, 'Day 2 — Back + Biceps'),
      (3, 'Day 3 — Legs + Arm Finisher'),
      (5, 'Day 4 — Shoulders + Arms'),
      (6, 'Day 5 — Upper (Width + Chest)')
    );
  if v_mismatched_count > 0 then
    raise exception 'Programme % slots are not in the expected post-move (Fri/Sat) state (% row(s) do not match). Aborting without changing anything.', v_program_id, v_mismatched_count;
  end if;

  select id into v_day4_slot_id from training_program_slots where program_id = v_program_id and weekday = 5 and name = 'Day 4 — Shoulders + Arms';
  select id into v_day5_slot_id from training_program_slots where program_id = v_program_id and weekday = 6 and name = 'Day 5 — Upper (Width + Chest)';

  -- Day 4 first (Fri -> Thu), vacating weekday 5 before Day 5 claims it.
  update training_program_slots set weekday = 4 where id = v_day4_slot_id;
  get diagnostics v_updated_count = row_count;
  if v_updated_count <> 1 then
    raise exception 'Expected to update exactly 1 row for Day 4, updated %', v_updated_count;
  end if;

  -- Then Day 5 (Sat -> Fri), now that weekday 5 is free.
  update training_program_slots set weekday = 5 where id = v_day5_slot_id;
  get diagnostics v_updated_count = row_count;
  if v_updated_count <> 1 then
    raise exception 'Expected to update exactly 1 row for Day 5, updated %', v_updated_count;
  end if;

  raise notice 'Rolled back: Day 4 restored to Thursday (weekday 4), Day 5 restored to Friday (weekday 5) for V3 programme % (user %).', v_program_id, v_user_id;
end $$;

select slot.weekday, slot.name
from training_program_slots slot
join training_programs p on p.id = slot.program_id
where p.user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
  and p.name = 'V3 – 12-Week Physique Lean Bulk'
order by slot.weekday;
-- Expected: 1 Day 1, 2 Day 2, 3 Day 3, 4 Day 4, 5 Day 5.

commit;
-- To abandon instead of committing, run `rollback;` in place of `commit;` above.

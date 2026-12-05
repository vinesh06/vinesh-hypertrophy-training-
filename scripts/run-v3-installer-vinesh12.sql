-- Calls install_vinesh_hypertrophy_v3_program() for exactly one account:
--   user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669' (Vinesh12 / stephenvinesh121@gmail.com)
--
-- There is no UI button for this (confirmed: install_vinesh_hypertrophy_v3_program
-- has zero callers anywhere in src/ — V2 has one, V3 does not). This is the
-- documented manual SQL step from docs/engineering/V3-ROLLOUT-RUNBOOK.md.
--
-- The function is `security definer` and reads `auth.uid()` to decide whose
-- programme to install. Running it as the Supabase SQL editor's `postgres`
-- role leaves auth.uid() NULL, which raises 'Authentication required' and
-- changes nothing (tested below). To call it as this specific user without
-- an app session, this script impersonates them for the duration of ONE
-- transaction only, via `set local role` + `set_config(..., true)` — the
-- `true` third argument makes each setting transaction-local; everything
-- reverts automatically on COMMIT or ROLLBACK, including the role.
--
-- Nothing here has been run against production.

begin;

set local role authenticated;
select set_config('request.jwt.claim.sub', '4e4f6e00-1323-49f3-a23a-7b113bb41669', true);
select set_config('request.jwt.claims', '{"sub":"4e4f6e00-1323-49f3-a23a-7b113bb41669","role":"authenticated"}', true);

-- Precondition: expect 0. The installer itself also refuses to run if an
-- open session exists on the currently-active programme — this is just a
-- human-readable check of the same fact before calling it.
select count(*) as open_sessions_before
from training_sessions
where user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669' and completed_at is null;

select install_vinesh_hypertrophy_v3_program();

-- Verification. Uses the explicit user_id, not auth.uid(), so these read
-- correctly even after the impersonated role above.
select name, is_active, start_date
from training_programs
where user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
  and name in ('Vinesh Hypertrophy Training V2', 'V3 – 12-Week Physique Lean Bulk')
order by name;
-- Expect: V2 row with is_active = false; V3 row with is_active = true,
-- start_date = 2026-12-07.

select count(*) as v3_slot_count
from training_program_slots slot
join training_programs p on p.id = slot.program_id
where p.user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
  and p.name = 'V3 – 12-Week Physique Lean Bulk';
-- Expect: 5.

select count(*) as v3_exercise_row_count
from training_slot_exercises se
join training_program_slots slot on slot.id = se.training_slot_id
join training_programs p on p.id = slot.program_id
where p.user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
  and p.name = 'V3 – 12-Week Physique Lean Bulk';
-- Expect: 47.

commit;
-- To abandon instead of committing, run `rollback;` in place of `commit;` above.

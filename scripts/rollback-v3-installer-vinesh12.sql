-- Reverses scripts/run-v3-installer-vinesh12.sql for exactly one account:
--   user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669' (Vinesh12 / stephenvinesh121@gmail.com)
--
-- Per docs/engineering/V3-ROLLOUT-RUNBOOK.md's "Rollback" section: both the
-- new V3 schema and programme row are additive, so rollback is just flipping
-- is_active back — nothing is dropped, nothing is lost in either direction.
--
-- Guarded: aborts and changes nothing unless it finds exactly the expected
-- post-install state first (V3 active, V2 inactive). Same impersonation
-- pattern as the install script, transaction-local.
--
-- Nothing here has been run against production.

begin;

set local role authenticated;
select set_config('request.jwt.claim.sub', '4e4f6e00-1323-49f3-a23a-7b113bb41669', true);
select set_config('request.jwt.claims', '{"sub":"4e4f6e00-1323-49f3-a23a-7b113bb41669","role":"authenticated"}', true);

do $$
declare
  v_user_id uuid := '4e4f6e00-1323-49f3-a23a-7b113bb41669';
  v_v3_active boolean;
  v_v2_active boolean;
begin
  select is_active into v_v3_active
  from training_programs where user_id = v_user_id and name = 'V3 – 12-Week Physique Lean Bulk';
  select is_active into v_v2_active
  from training_programs where user_id = v_user_id and name = 'Vinesh Hypertrophy Training V2';

  if v_v3_active is distinct from true then
    raise exception 'V3 is not currently active (found %). Nothing to roll back — aborting.', v_v3_active;
  end if;
  if v_v2_active is distinct from false then
    raise exception 'V2 is not currently inactive (found %). State does not match the expected post-install state — aborting without changing anything.', v_v2_active;
  end if;

  update training_programs set is_active = false
  where user_id = v_user_id and name = 'V3 – 12-Week Physique Lean Bulk';
  update training_programs set is_active = true
  where user_id = v_user_id and name = 'Vinesh Hypertrophy Training V2';

  raise notice 'Rolled back for user %: V2 reactivated, V3 deactivated. No rows dropped.', v_user_id;
end $$;

select name, is_active
from training_programs
where user_id = '4e4f6e00-1323-49f3-a23a-7b113bb41669'
  and name in ('Vinesh Hypertrophy Training V2', 'V3 – 12-Week Physique Lean Bulk')
order by name;
-- Expect: V2 is_active = true, V3 is_active = false.

commit;
-- To abandon instead of committing, run `rollback;` in place of `commit;` above.

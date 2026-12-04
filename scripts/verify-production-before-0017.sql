-- READ-ONLY verification: confirms production matches what 0017 assumes,
-- BEFORE 0017 is applied. Every statement below is a SELECT; nothing here
-- inserts, updates, deletes, or alters anything. Safe to paste into the
-- Supabase SQL editor on the production project as-is.
--
-- Run this after the backup step and before applying 0017 (see
-- docs/engineering/V3-ROLLOUT-RUNBOOK.md for the full order). Read every
-- result against the "expected" note in its own comment — a result that
-- contradicts its note means investigate before proceeding, not apply 0017
-- anyway.

-- =============================================================================
-- 1. Migration 0016 (skip exercise) is actually applied: its columns and its
--    guarded function exist. Expected: 2 rows (skipped_at, skipped_reason)
--    from the first query, and exactly 1 row from the second.
-- =============================================================================
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'training_session_exercises'
  and column_name in ('skipped_at', 'skipped_reason')
order by column_name;

select proname, pronargs
from pg_proc
where proname = 'set_training_session_exercise_skipped';

-- =============================================================================
-- 2. The V2 programme row exists and is active for at least one account.
--    Expected: at least 1 row, is_active = true. (0017's installer
--    deactivates whichever programme is active when it runs, so confirm
--    here which account(s) will be affected before you ever call it.)
-- =============================================================================
select id, user_id, name, is_active, start_date
from public.training_programs
where name = 'Vinesh Hypertrophy Training V2'
order by is_active desc, start_date;

-- =============================================================================
-- 3. Every exercise_library slug the V3 seed references by an existing slug
--    (i.e. everything except the 7 new rows 0017 itself inserts) must
--    already exist. Expected: 31 rows back, all present=true. Any row with
--    present=false means 0017's installer will fail at that exercise on
--    first call (it joins on exercise_library.slug and finds nothing).
-- =============================================================================
with expected_existing_slugs(slug) as (
  values
    ('incline-dumbbell-press'), ('flat-dumbbell-press'), ('low-incline-cable-fly'),
    ('cable-triceps-pressdown'), ('overhead-cable-triceps-extension'), ('overhead-dumbbell-triceps-extension'),
    ('cable-lateral-raise'), ('bodyweight-pull-up'), ('lat-pulldown'), ('chest-supported-row'),
    ('seated-cable-row'), ('incline-dumbbell-curl'), ('hammer-curl'), ('back-squat'), ('hack-squat'),
    ('smith-machine-squat'), ('romanian-deadlift'), ('lying-leg-curl'), ('seated-leg-curl'),
    ('standing-calf-raise'), ('cable-curl'), ('dumbbell-shoulder-press'), ('dumbbell-lateral-raise'),
    ('reverse-pec-deck'), ('cable-rear-delt-fly'), ('ez-bar-curl'), ('weighted-dip'),
    ('smith-machine-incline-press'), ('face-pull'), ('cable-crunch'), ('hanging-leg-raise')
)
select e.slug, (el.id is not null) as present
from expected_existing_slugs e
left join public.exercise_library el on el.slug = e.slug
order by present asc, e.slug;

-- =============================================================================
-- 3b. The 7 NEW slugs 0017 will insert must NOT already exist (if any of
--     these come back present=true, something unexpected already added
--     them — investigate before applying 0017's `on conflict do nothing`,
--     which would then silently keep the existing row instead of yours).
--     Expected: 7 rows, all present=false.
-- =============================================================================
with new_slugs(slug) as (
  values ('flat-barbell-bench-press'), ('barbell-row'), ('t-bar-row'), ('ab-wheel-rollout'), ('leg-press'), ('bodyweight-dip'), ('close-grip-push-up')
)
select n.slug, exists(select 1 from public.exercise_library el where el.slug = n.slug) as present
from new_slugs n
order by n.slug;

-- =============================================================================
-- 4. The superset_group column must NOT exist yet on either table. Expected:
--    0 rows from each query. If either returns a row, 0017's
--    `add column if not exists` is still safe (it's idempotent either way),
--    but it means something else already added this column — investigate.
-- =============================================================================
select table_name, column_name
from information_schema.columns
where table_schema = 'public' and column_name = 'superset_group'
  and table_name in ('training_slot_exercises', 'training_session_exercises');

-- 4b. Same check for the cycle-restart columns on training_programs.
-- Expected: 0 rows.
select table_name, column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'training_programs'
  and column_name in ('cycle_restart_date', 'cycle_restart_week');

-- =============================================================================
-- 5. Grants on existing sensitive functions: authenticated should have
--    EXECUTE, and anon/PUBLIC should not. Expected: every row's grantee is
--    "authenticated" (never "anon" or "PUBLIC"). This is the same pattern
--    0017's new functions must also follow — this just confirms the
--    existing ones are still correctly locked down before you add more.
-- =============================================================================
select routine_name, grantee, privilege_type
from information_schema.role_routine_grants
where routine_schema = 'public'
  and routine_name in (
    'install_vinesh_hypertrophy_v2_program',
    'start_or_resume_training_session',
    'save_training_set_log',
    'complete_training_session',
    'set_training_session_exercise_skipped',
    'confirm_training_session_substitution'
  )
order by routine_name, grantee;

-- =============================================================================
-- Summary: what "ready to apply 0017" looks like
--   1. Both 0016 checks return rows (columns exist, function exists).
--   2. At least one active V2 programme row, and you know whose account it
--      belongs to (0017's installer will deactivate it when called for
--      that account — not before, and not for any other account).
--   3. All 31 existing-slug rows present=true.
--   3b. All 7 new-slug rows present=false.
--   4 / 4b. Both column checks return 0 rows.
--   5. No anon/PUBLIC grantee rows for any listed function.
-- =============================================================================

-- READ-ONLY verification: confirms production matches what 0017 assumes,
-- BEFORE 0017 is applied. This is ONE statement (a single SELECT, built from
-- a WITH clause of read-only CTEs and a UNION ALL of check rows); nothing
-- here inserts, updates, deletes, or alters anything. Safe to paste into the
-- Supabase SQL editor on the production project as-is.
--
-- Run this after the backup step and before applying 0017 (see
-- docs/engineering/V3-ROLLOUT-RUNBOOK.md for the full order). Read every
-- row's `status` column — any FAIL means investigate before proceeding, not
-- apply 0017 anyway. The `actual` column names exactly what's missing or
-- unexpectedly present so you don't have to re-run anything to find out.

with

-- =============================================================================
-- 1 / 1b. Migration 0016 (skip exercise) is actually applied: its columns
-- and its guarded function exist. Expected: both skipped_at and
-- skipped_reason present, and the function present.
-- =============================================================================
skip_columns as (
  select column_name
  from information_schema.columns
  where table_schema = 'public' and table_name = 'training_session_exercises'
    and column_name in ('skipped_at', 'skipped_reason')
),

-- =============================================================================
-- 3 / 3b. Every exercise_library slug the V3 seed references by an existing
-- slug (everything except the 7 new rows 0017 itself inserts) must already
-- exist; the 7 new slugs must NOT already exist (if they do, something
-- unexpected added them, and 0017's `on conflict do nothing` would silently
-- keep that existing row instead of the one this proposal defines).
-- =============================================================================
expected_existing_slugs(slug) as (
  values
    ('incline-dumbbell-press'), ('flat-dumbbell-press'), ('low-incline-cable-fly'),
    ('cable-triceps-pressdown'), ('overhead-cable-triceps-extension'), ('overhead-dumbbell-triceps-extension'),
    ('cable-lateral-raise'), ('bodyweight-pull-up'), ('lat-pulldown'), ('chest-supported-row'),
    ('seated-cable-row'), ('incline-dumbbell-curl'), ('hammer-curl'), ('back-squat'), ('hack-squat'),
    ('smith-machine-squat'), ('romanian-deadlift'), ('lying-leg-curl'), ('seated-leg-curl'),
    ('standing-calf-raise'), ('cable-curl'), ('dumbbell-shoulder-press'), ('dumbbell-lateral-raise'),
    ('reverse-pec-deck'), ('cable-rear-delt-fly'), ('ez-bar-curl'), ('weighted-dip'),
    ('smith-machine-incline-press'), ('face-pull'), ('cable-crunch'), ('hanging-leg-raise')
),
existing_slug_check as (
  select e.slug, (el.id is not null) as present
  from expected_existing_slugs e
  left join public.exercise_library el on el.slug = e.slug
),
new_slugs(slug) as (
  values ('flat-barbell-bench-press'), ('barbell-row'), ('t-bar-row'), ('ab-wheel-rollout'), ('leg-press'), ('bodyweight-dip'), ('close-grip-push-up')
),
new_slug_check as (
  select n.slug, exists(select 1 from public.exercise_library el where el.slug = n.slug) as present
  from new_slugs n
),

-- =============================================================================
-- 4 / 4b. The superset_group column (on both tables) and the cycle-restart
-- columns (on training_programs) must NOT exist yet. 0017's `add column if
-- not exists` is safe either way, but a column already present means
-- something else added it first and is worth investigating before applying.
-- =============================================================================
superset_columns as (
  select table_name, column_name
  from information_schema.columns
  where table_schema = 'public' and column_name = 'superset_group'
    and table_name in ('training_slot_exercises', 'training_session_exercises')
),
cycle_restart_columns as (
  select table_name, column_name
  from information_schema.columns
  where table_schema = 'public' and table_name = 'training_programs'
    and column_name in ('cycle_restart_date', 'cycle_restart_week')
),

-- =============================================================================
-- 5. Grants on existing sensitive functions: anon/PUBLIC must have no
-- EXECUTE grant (authenticated having it is expected and not itself checked
-- here — this check is specifically about who must NOT have access). This
-- is the same pattern 0017's own new functions must follow.
-- =============================================================================
unsafe_grants as (
  select routine_name, grantee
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
    and privilege_type = 'EXECUTE'
    and grantee in ('anon', 'PUBLIC')
),

checks as (
  select 1 as sort_order,
    '1. 0016 skip columns exist (training_session_exercises.skipped_at, skipped_reason)' as check_name,
    '2 columns present' as expected,
    (select count(*) from skip_columns)::text || ' present: ' || coalesce((select string_agg(column_name, ', ' order by column_name) from skip_columns), 'none') as actual,
    case when (select count(*) from skip_columns) = 2 then 'PASS' else 'FAIL' end as status

  union all
  select 2,
    '1b. 0016 guarded function exists (set_training_session_exercise_skipped)',
    '1 function present',
    (select count(*) from pg_proc where proname = 'set_training_session_exercise_skipped')::text || ' present',
    case when exists (select 1 from pg_proc where proname = 'set_training_session_exercise_skipped') then 'PASS' else 'FAIL' end

  union all
  select 3,
    '2. V2 programme row exists and is active (Vinesh Hypertrophy Training V2)',
    'at least 1 active row',
    (select count(*) from public.training_programs where name = 'Vinesh Hypertrophy Training V2' and is_active)::text || ' active row(s) (' ||
      coalesce((select string_agg(user_id::text, ', ') from public.training_programs where name = 'Vinesh Hypertrophy Training V2' and is_active), 'none') || ')',
    case when exists (select 1 from public.training_programs where name = 'Vinesh Hypertrophy Training V2' and is_active) then 'PASS' else 'FAIL' end

  union all
  select 4,
    '3. Existing exercise_library slugs 0017 references (31 expected to already exist)',
    '31 present, 0 missing',
    (select count(*) filter (where present) from existing_slug_check)::text || ' present' ||
      coalesce((select '; MISSING: ' || string_agg(slug, ', ' order by slug) from existing_slug_check where not present), ''),
    case when (select count(*) filter (where not present) from existing_slug_check) = 0 then 'PASS' else 'FAIL' end

  union all
  select 5,
    '3b. New exercise_library slugs 0017 will insert (7 expected to NOT already exist)',
    '0 present',
    (select count(*) filter (where present) from new_slug_check)::text || ' present' ||
      coalesce((select '; UNEXPECTEDLY PRESENT: ' || string_agg(slug, ', ' order by slug) from new_slug_check where present), ''),
    case when (select count(*) filter (where present) from new_slug_check) = 0 then 'PASS' else 'FAIL' end

  union all
  select 6,
    '4. superset_group column does not exist yet (training_slot_exercises, training_session_exercises)',
    '0 columns found',
    (select count(*) from superset_columns)::text || ' found' ||
      coalesce((select '; ON: ' || string_agg(table_name, ', ' order by table_name) from superset_columns), ''),
    case when (select count(*) from superset_columns) = 0 then 'PASS' else 'FAIL' end

  union all
  select 7,
    '4b. cycle_restart_date/cycle_restart_week columns do not exist yet (training_programs)',
    '0 columns found',
    (select count(*) from cycle_restart_columns)::text || ' found' ||
      coalesce((select '; COLUMNS: ' || string_agg(column_name, ', ' order by column_name) from cycle_restart_columns), ''),
    case when (select count(*) from cycle_restart_columns) = 0 then 'PASS' else 'FAIL' end

  union all
  select 8,
    '5. anon/PUBLIC have no EXECUTE on existing sensitive training functions',
    '0 anon/PUBLIC grants',
    (select count(*) from unsafe_grants)::text || ' found' ||
      coalesce((select '; ' || string_agg(routine_name || ' -> ' || grantee, ', ' order by routine_name) from unsafe_grants), ''),
    case when (select count(*) from unsafe_grants) = 0 then 'PASS' else 'FAIL' end
)

select check_name, expected, actual, status
from checks
order by sort_order;

-- =============================================================================
-- Summary: "ready to apply 0017" means every row above has status = 'PASS'.
-- A FAIL on 1/1b means 0016 is not actually applied yet - stop, 0017 assumes
-- it is. A FAIL on 2 means confirm which account(s) 0017's installer would
-- affect before ever calling it. A FAIL on 3 lists exactly which slug(s) are
-- missing, pointing at exactly where the installer would fail on first call.
-- A FAIL on 3b, 4, or 4b means something unexpected already exists -
-- investigate before relying on 0017's `on conflict do nothing` /
-- `add column if not exists` to silently do the right thing. A FAIL on 5
-- names exactly which function/role combination is over-privileged.
-- =============================================================================

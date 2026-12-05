-- PROPOSAL ONLY — DO NOT APPLY WITHOUT EXPLICIT APPROVAL.
--
-- Forward-only follow-up to the already-applied 0010/0014/0015 rebuilt
-- foundation. It adds the "V3 – 12-Week Physique Lean Bulk" programme as a new,
-- separately-named training_programs row, alongside — not replacing — V2.
-- It does not alter legacy data, existing V2 rows, or any completed history.
--
-- Backup first. See docs/engineering/V3-ROLLOUT-RUNBOOK.md for the exact
-- backup and post-migration verification steps before this is ever applied
-- to the hosted project. Nothing in this file is executed by writing it.

begin;

-- ---------------------------------------------------------------------------
-- 1. New exercise_library rows this programme needs that have no existing
--    faithful match. Purely additive; existing rows are untouched.
-- ---------------------------------------------------------------------------
insert into public.exercise_library (
  slug, display_name, equipment, movement_pattern, exercise_type, laterality,
  logging_unit, default_sets, default_rep_min, default_rep_max, default_rir,
  default_rest_seconds, progression_method
) values
  ('flat-barbell-bench-press', 'Flat Barbell Bench Press', array['barbell', 'bench'], 'horizontal_press', 'compound', 'bilateral', 'external_load_kg', 3, 6, 10, 1, 165, 'double_progression'),
  ('barbell-row', 'Barbell Row', array['barbell'], 'horizontal_row', 'compound', 'bilateral', 'external_load_kg', 3, 6, 10, 1, 165, 'double_progression'),
  ('t-bar-row', 'T-Bar Row', array['t-bar machine or landmine'], 'horizontal_row', 'compound', 'bilateral', 'external_load_kg', 3, 6, 10, 1, 165, 'double_progression'),
  ('ab-wheel-rollout', 'Ab Wheel Rollout', array['ab wheel'], 'trunk_flexion', 'compound', 'bilateral', 'bodyweight', 3, 8, 15, 0, 60, 'bodyweight_reps'),
  ('leg-press', 'Leg Press', array['leg press machine'], 'squat', 'compound', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 120, 'double_progression'),
  ('bodyweight-dip', 'Bodyweight Dip', array['dip station'], 'dip', 'compound', 'bilateral', 'bodyweight', 3, 8, 15, 0, 75, 'bodyweight_reps'),
  -- 'bodyweight' (not an empty array) matches this catalogue's existing
  -- convention: every row lists at least one equipment tag, and
  -- suggestSubstitutes' equipment match has no "needs nothing" path for a
  -- genuinely empty array — it would otherwise filter this exercise out
  -- whenever a user has selected any equipment at all.
  ('close-grip-push-up', 'Close-Grip Push-Up', array['bodyweight'], 'horizontal_press', 'compound', 'bilateral', 'bodyweight', 3, 8, 15, 0, 75, 'bodyweight_reps')
on conflict (slug) do nothing;

update public.exercise_library
set description = case slug
  when 'flat-barbell-bench-press' then 'A flat barbell pressing variation with a mid-chest emphasis.'
  when 'barbell-row' then 'A bent-over barbell rowing variation for back thickness and width.'
  when 't-bar-row' then 'A chest-braced or landmine rowing variation for back thickness.'
  when 'ab-wheel-rollout' then 'A loaded anti-extension core variation.'
  when 'leg-press' then 'A machine-based, knee-dominant lower-body compound variation.'
  when 'bodyweight-dip' then 'A bodyweight dip variation with lower-chest and triceps involvement.'
  when 'close-grip-push-up' then 'A close-grip push-up variation emphasising triceps.'
  else description
end
where slug in ('flat-barbell-bench-press', 'barbell-row', 't-bar-row', 'ab-wheel-rollout', 'leg-press', 'bodyweight-dip', 'close-grip-push-up');

with mappings(exercise_slug, muscle_name, contribution, volume_credit) as (
  values
    ('flat-barbell-bench-press', 'mid_chest', 'primary', 1.0::numeric), ('flat-barbell-bench-press', 'anterior_delts', 'secondary', 0.5::numeric), ('flat-barbell-bench-press', 'triceps_lateral_head', 'secondary', 0.25::numeric), ('flat-barbell-bench-press', 'triceps_medial_head', 'secondary', 0.25::numeric),
    ('barbell-row', 'lats', 'primary', 1.0::numeric), ('barbell-row', 'rhomboids', 'secondary', 0.5::numeric), ('barbell-row', 'mid_traps', 'secondary', 0.25::numeric), ('barbell-row', 'biceps', 'secondary', 0.25::numeric),
    ('t-bar-row', 'rhomboids', 'primary', 1.0::numeric), ('t-bar-row', 'lats', 'secondary', 0.5::numeric), ('t-bar-row', 'mid_traps', 'secondary', 0.25::numeric),
    ('ab-wheel-rollout', 'abs', 'primary', 1.0::numeric), ('ab-wheel-rollout', 'trunk_stability', 'secondary', 0.5::numeric), ('ab-wheel-rollout', 'lats', 'secondary', 0.25::numeric),
    ('leg-press', 'quads', 'primary', 1.0::numeric), ('leg-press', 'glutes', 'secondary', 0.25::numeric),
    ('bodyweight-dip', 'lower_chest', 'primary', 1.0::numeric), ('bodyweight-dip', 'triceps_lateral_head', 'secondary', 0.25::numeric), ('bodyweight-dip', 'triceps_medial_head', 'secondary', 0.25::numeric),
    ('close-grip-push-up', 'triceps_lateral_head', 'primary', 0.6::numeric), ('close-grip-push-up', 'triceps_medial_head', 'primary', 0.4::numeric), ('close-grip-push-up', 'mid_chest', 'secondary', 0.25::numeric)
)
insert into public.exercise_library_muscles(exercise_id, muscle_name, contribution, volume_credit)
select exercise.id, mappings.muscle_name, mappings.contribution, mappings.volume_credit
from mappings join public.exercise_library exercise on exercise.slug = mappings.exercise_slug
on conflict (exercise_id, muscle_name) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Superset grouping. Display-only: it changes no ownership, RLS, or write
--    path. Two session exercises sharing a non-null value are shown together
--    in the UI; nothing in the schema enforces them being logged together.
-- ---------------------------------------------------------------------------
alter table public.training_slot_exercises
  add column if not exists superset_group text;
alter table public.training_session_exercises
  add column if not exists superset_group text;

-- ---------------------------------------------------------------------------
-- 3. Manual "restart from week N" override. When set, cycle-phase resolution
--    (computed entirely in application code from these two columns) counts
--    forward from restart_week as of restart_date instead of the programme's
--    original start_date. Both null (the default) means "use start_date".
-- ---------------------------------------------------------------------------
alter table public.training_programs
  add column if not exists cycle_restart_date date,
  add column if not exists cycle_restart_week smallint,
  add constraint training_programs_cycle_restart_shape check (
    (cycle_restart_date is null and cycle_restart_week is null)
    or (cycle_restart_date is not null and cycle_restart_week between 1 and 12)
  ) not valid;

create or replace function public.set_training_programme_cycle_restart(
  p_training_program_id uuid,
  p_restart_week smallint
)
returns table (id uuid, cycle_restart_date date, cycle_restart_week smallint)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_restart_week is null or p_restart_week < 1 or p_restart_week > 12 then
    raise exception 'Choose a week between 1 and 12 to restart the cycle from';
  end if;
  -- Supabase runs its database in UTC. `current_date` would read the wrong
  -- calendar day for any call between 00:00 and 08:00 Malaysia time (already
  -- the next MYT day while UTC still reads the previous one) — the same
  -- class of bug documented for the application-side cycle resolver in
  -- src/lib/training-programme-cycle.mjs. Convert explicitly instead.
  return query
  update public.training_programs program
  set cycle_restart_date = (now() at time zone 'Asia/Kuala_Lumpur')::date, cycle_restart_week = p_restart_week
  where program.id = p_training_program_id and program.user_id = v_user_id
  returning program.id, program.cycle_restart_date, program.cycle_restart_week;
  if not found then raise exception 'Training programme is not available to this user'; end if;
end;
$$;
revoke all on function public.set_training_programme_cycle_restart(uuid, smallint) from public, anon;
grant execute on function public.set_training_programme_cycle_restart(uuid, smallint) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The V3 installer. Mirrors install_vinesh_hypertrophy_v2_program's
--    security pattern exactly (security definer, auth.uid()-derived owner,
--    advisory lock, one-active-programme guard) but deactivates V2 instead of
--    Foundation, and keeps it installed/queryable, never deleted.
--
--    Every exercise below uses a single rep range and RIR range applied
--    uniformly across its working sets (as prescribed), written directly as
--    working_set_prescriptions JSON rather than through 0014's label-keyed
--    normalise_v2_working_set_prescriptions lookup — that lookup was built
--    for V2's many individually-varying sets and would be a brittle, growing
--    liability to extend for a programme that does not need it.
-- ---------------------------------------------------------------------------
-- Plain `integer`, not `smallint`, for the whole-number parameters: the
-- installer's specs CTE below supplies untyped integer literals, and
-- integer → smallint is only an assignment cast in Postgres (valid for an
-- INSERT target column, not for function-call overload resolution) — passing
-- an untyped integer literal here against a smallint parameter fails to
-- resolve. Confirmed by a disposable-Postgres dry run before this fix.
create or replace function public.v3_uniform_prescription(
  p_sets integer, p_rep_min integer, p_rep_max integer,
  p_rir_min numeric, p_rir_max numeric, p_rest_min integer, p_rest_max integer
)
returns jsonb
language sql immutable set search_path = pg_catalog as $$
  select jsonb_agg(jsonb_build_object(
    'setNumber', set_number, 'repMin', p_rep_min, 'repMax', p_rep_max,
    'rirMin', p_rir_min, 'rirMax', p_rir_max,
    'restMinSeconds', p_rest_min, 'restMaxSeconds', p_rest_max,
    'technicalFailure', false, 'loadInstruction', null, 'techniqueInstruction', null
  ) order by set_number)
  from generate_series(1, p_sets) as set_number;
$$;

create or replace function public.install_vinesh_hypertrophy_v3_program()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_program_id uuid;
  v_program_active boolean;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':v3-programme-install', 0));

  select id, is_active into v_program_id, v_program_active
  from public.training_programs
  where user_id = v_user_id and name = 'V3 – 12-Week Physique Lean Bulk';
  if v_program_id is not null then
    if v_program_active then return v_program_id; end if;
    raise exception 'An inactive V3 programme already exists; reactivate it only through the approved migration flow rather than creating another copy';
  end if;

  -- Refuse to proceed - before changing anything - if the currently active
  -- programme has an unfinished session. Deactivating that programme would
  -- leave the session open and orphaned (see the runbook's "Open-session
  -- behavior" note): save/skip/complete/substitute never check whether a
  -- session's programme is still active, so it would stay fully writable,
  -- and completing it later would mix its volume into V3's own analytics.
  -- This never closes or modifies the session itself - only the athlete
  -- finishing or explicitly abandoning it does that, through the ordinary
  -- workout UI.
  if exists (
    select 1
    from public.training_sessions session
    join public.training_program_slots slot on slot.id = session.training_slot_id
    join public.training_programs active_program on active_program.id = slot.program_id
    where session.user_id = v_user_id
      and session.completed_at is null
      and active_program.user_id = v_user_id
      and active_program.is_active
  ) then
    raise exception 'Finish or abandon your in-progress workout before installing V3';
  end if;

  -- Deactivate any other active rebuilt programme (V2 included) without
  -- deleting it or its history, exactly as V2's own installer does for a
  -- prior Foundation programme.
  update public.training_programs
  set is_active = false
  where user_id = v_user_id and is_active;

  -- Edit this literal date to the first Monday you actually start if
  -- installing after 7 Dec 2026, or call
  -- set_training_programme_cycle_restart(<programme id>, 1) right after
  -- install instead of editing this file.
  insert into public.training_programs(user_id, name, start_date, is_active, programme_guidance)
  values (v_user_id, 'V3 – 12-Week Physique Lean Bulk', date '2026-12-07', true, jsonb_build_array(
    'Double progression within each exercise''s own rep and RIR range; add the configured increment only once every working set reaches the top of the range at or above the prescribed RIR floor.',
    'Weeks 1–2 are calibration: record sets at the prescribed range; no numeric target is calculated yet.',
    'Weeks 7 and 12 are deload: hold the last working weight for about 60% of the usual sets at RIR 3; no progression target is calculated.',
    'A deload week is excluded from progression history, so the week after a deload compares against the last normal training week, not the deload week.',
    'Week 12 ends with a body-composition rescan.'
  ))
  returning id into v_program_id;

  insert into public.training_program_slots(program_id, weekday, name, training_intent, order_index) values
    (v_program_id, 1, 'Day 1 — Chest + Triceps', 'Chest width/thickness and triceps', 1),
    (v_program_id, 2, 'Day 2 — Back + Biceps', 'Back width/thickness and biceps', 2),
    (v_program_id, 3, 'Day 3 — Legs + Arm Finisher', 'Lower body plus an arm finisher superset', 3),
    (v_program_id, 4, 'Day 4 — Shoulders + Arms', 'Shoulder width/roundness and arms', 4),
    (v_program_id, 5, 'Day 5 — Upper (Width + Chest)', 'Back width and chest, lighter finishing day', 5);

  -- increment_kind: 'barbell' = 2.5, 'db' = 2 (per hand, not doubled), 'cable_machine' = 2.5 (default), null = bodyweight.
  --
  -- Four exercises have ambiguous equipment in exercise_library and are
  -- documented here rather than silently defaulted:
  --   - romanian-deadlift (equipment: 'barbell or dumbbells') -> 2.5, barbell convention, since the slot defaults to the barbell variant.
  --   - chest-supported-row (equipment: 'machine or bench, dumbbells') -> 2.5, machine convention, since the row machine is the more common setup for this cue.
  --   - ez-bar-curl (equipment: 'ez-bar') -> 2.5, barbell convention: an EZ-bar is loaded with the same plates as a barbell, not per-hand like a dumbbell.
  --   - weighted-dip (equipment: 'dip station, weight belt') -> 2.5, matching the machine/cable default: belt plates and chain increments conventionally step in the same 2.5 kg units.
  with specs(slot_name, role_key, exercise_slug, is_default, order_index, sets, rep_min, rep_max, rir_min, rir_max, rest_min, rest_max, increment_kg, superset_group) as (
    values
      -- Day 1
      ('Day 1 — Chest + Triceps','incline-press','incline-dumbbell-press',true,1,4,6,10,1,2,150,180,2.0,null),
      ('Day 1 — Chest + Triceps','flat-press','flat-barbell-bench-press',true,2,3,6,10,1,2,150,180,2.5,null),
      ('Day 1 — Chest + Triceps','flat-press','flat-dumbbell-press',false,2,3,6,10,1,2,150,180,2.0,null),
      ('Day 1 — Chest + Triceps','chest-fly','low-incline-cable-fly',true,3,3,12,15,0,1,75,75,2.5,null),
      ('Day 1 — Chest + Triceps','triceps-pushdown','cable-triceps-pressdown',true,4,3,10,15,0,1,75,75,2.5,null),
      ('Day 1 — Chest + Triceps','triceps-overhead','overhead-cable-triceps-extension',true,5,3,10,15,0,1,75,75,2.5,null),
      ('Day 1 — Chest + Triceps','triceps-overhead','overhead-dumbbell-triceps-extension',false,5,3,10,15,0,1,75,75,2.0,null),
      ('Day 1 — Chest + Triceps','lateral-raise','cable-lateral-raise',true,6,2,15,20,0,1,60,60,2.5,null),

      -- Day 2
      ('Day 2 — Back + Biceps','vertical-pull','bodyweight-pull-up',true,1,4,6,10,1,2,150,180,null,null),
      ('Day 2 — Back + Biceps','vertical-pull','lat-pulldown',false,1,4,6,10,1,2,150,180,2.5,null),
      ('Day 2 — Back + Biceps','row','barbell-row',true,2,3,6,10,1,2,150,180,2.5,null),
      ('Day 2 — Back + Biceps','row','t-bar-row',false,2,3,6,10,1,2,150,180,2.5,null),
      ('Day 2 — Back + Biceps','seated-row','chest-supported-row',true,3,3,8,12,1,2,120,120,2.5,null),
      ('Day 2 — Back + Biceps','seated-row','seated-cable-row',false,3,3,8,12,1,2,120,120,2.5,null),
      ('Day 2 — Back + Biceps','incline-curl','incline-dumbbell-curl',true,4,3,10,12,0,1,75,75,2.0,null),
      ('Day 2 — Back + Biceps','hammer-curl','hammer-curl',true,5,3,10,15,0,1,75,75,2.0,null),
      ('Day 2 — Back + Biceps','core','ab-wheel-rollout',true,6,3,8,15,0,1,60,60,null,null),

      -- Day 3
      ('Day 3 — Legs + Arm Finisher','squat','back-squat',true,1,4,6,10,1,2,150,180,2.5,null),
      ('Day 3 — Legs + Arm Finisher','squat','hack-squat',false,1,4,6,10,1,2,150,180,2.5,null),
      ('Day 3 — Legs + Arm Finisher','squat','smith-machine-squat',false,1,4,6,10,1,2,150,180,2.5,null),
      ('Day 3 — Legs + Arm Finisher','hip-hinge','romanian-deadlift',true,2,3,8,10,1,2,120,120,2.5,null),
      ('Day 3 — Legs + Arm Finisher','leg-press','leg-press',true,3,3,10,15,1,1,120,120,2.5,null),
      ('Day 3 — Legs + Arm Finisher','leg-curl','lying-leg-curl',true,4,3,10,15,0,1,75,75,2.5,null),
      ('Day 3 — Legs + Arm Finisher','leg-curl','seated-leg-curl',false,4,3,10,15,0,1,75,75,2.5,null),
      ('Day 3 — Legs + Arm Finisher','calf-raise','standing-calf-raise',true,5,4,12,20,0,1,60,60,2.5,null),
      ('Day 3 — Legs + Arm Finisher','arm-finisher-curl','cable-curl',true,6,3,10,15,0,1,90,90,2.5,'day3-arm-finisher'),
      ('Day 3 — Legs + Arm Finisher','arm-finisher-pushdown','cable-triceps-pressdown',true,7,3,10,15,0,1,90,90,2.5,'day3-arm-finisher'),

      -- Day 4
      ('Day 4 — Shoulders + Arms','shoulder-press','dumbbell-shoulder-press',true,1,3,6,10,1,2,120,120,2.0,null),
      ('Day 4 — Shoulders + Arms','lateral-raise','dumbbell-lateral-raise',true,2,4,12,20,0,1,60,60,2.0,null),
      ('Day 4 — Shoulders + Arms','lateral-raise','cable-lateral-raise',false,2,4,12,20,0,1,60,60,2.5,null),
      ('Day 4 — Shoulders + Arms','rear-delt-fly','reverse-pec-deck',true,3,3,12,20,0,1,60,60,2.5,null),
      ('Day 4 — Shoulders + Arms','rear-delt-fly','cable-rear-delt-fly',false,3,3,12,20,0,1,60,60,2.5,null),
      ('Day 4 — Shoulders + Arms','biceps-curl','ez-bar-curl',true,4,3,8,12,0,1,75,75,2.5,null),
      ('Day 4 — Shoulders + Arms','biceps-curl','cable-curl',false,4,3,8,12,0,1,75,75,2.5,null),
      ('Day 4 — Shoulders + Arms','dip','bodyweight-dip',true,5,3,8,15,0,1,75,75,null,null),
      ('Day 4 — Shoulders + Arms','dip','close-grip-push-up',false,5,3,8,15,0,1,75,75,null,null),
      ('Day 4 — Shoulders + Arms','dip','weighted-dip',false,5,3,8,15,0,1,75,75,2.5,null),
      ('Day 4 — Shoulders + Arms','lateral-raise-finisher','cable-lateral-raise',true,6,2,15,25,0,0,60,60,2.5,null),

      -- Day 5
      ('Day 5 — Upper (Width + Chest)','wide-pulldown','lat-pulldown',true,1,3,8,12,1,1,120,120,2.5,null),
      ('Day 5 — Upper (Width + Chest)','incline-press','incline-dumbbell-press',true,2,3,8,12,1,2,120,120,2.0,null),
      ('Day 5 — Upper (Width + Chest)','incline-press','smith-machine-incline-press',false,2,3,8,12,1,2,120,120,2.5,null),
      ('Day 5 — Upper (Width + Chest)','wide-elbow-row','seated-cable-row',true,3,3,10,12,1,1,90,90,2.5,null),
      ('Day 5 — Upper (Width + Chest)','wide-elbow-row','chest-supported-row',false,3,3,10,12,1,1,90,90,2.5,null),
      ('Day 5 — Upper (Width + Chest)','lateral-raise','cable-lateral-raise',true,4,3,12,20,0,1,60,60,2.5,null),
      ('Day 5 — Upper (Width + Chest)','face-pull','face-pull',true,5,2,15,20,1,1,60,60,2.5,null),
      ('Day 5 — Upper (Width + Chest)','cable-crunch','cable-crunch',true,6,3,10,15,0,1,60,60,2.5,null),
      ('Day 5 — Upper (Width + Chest)','hanging-leg-raise','hanging-leg-raise',true,7,3,10,15,0,1,60,60,null,null)
  )
  insert into public.training_slot_exercises(
    training_slot_id, role_key, exercise_id, is_default, order_index, target_sets,
    rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg,
    superset_group, working_set_prescriptions
  )
  select
    slot.id, specs.role_key, exercise.id, specs.is_default, specs.order_index, specs.sets,
    specs.rep_min, specs.rep_max, specs.rir_min, (specs.rest_min + specs.rest_max) / 2, specs.increment_kg,
    specs.superset_group,
    public.v3_uniform_prescription(specs.sets, specs.rep_min, specs.rep_max, specs.rir_min, specs.rir_max, specs.rest_min, specs.rest_max)
  from specs
  join public.training_program_slots slot on slot.program_id = v_program_id and slot.name = specs.slot_name
  join public.exercise_library exercise on exercise.slug = specs.exercise_slug;

  -- Execution cue for the one exercise whose technique note matters beyond
  -- the rep/RIR/rest numbers already captured above. This must run inside
  -- the installer, scoped to v_program_id — a standalone post-migration
  -- UPDATE would run once at migration-apply time, before any user has ever
  -- called this installer, and would match zero rows for every account.
  update public.training_slot_exercises option
  set execution_cue = 'Keep elbows wide through the pull.'
  where option.role_key = 'wide-elbow-row'
    and option.training_slot_id in (select id from public.training_program_slots where program_id = v_program_id);

  return v_program_id;
end;
$$;

revoke all on function public.v3_uniform_prescription(integer, integer, integer, numeric, numeric, integer, integer) from public, anon;
revoke all on function public.install_vinesh_hypertrophy_v3_program() from public, anon;
grant execute on function public.install_vinesh_hypertrophy_v3_program() to authenticated;

commit;

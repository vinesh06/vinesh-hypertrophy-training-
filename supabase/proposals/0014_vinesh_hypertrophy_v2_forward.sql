-- APPLIED FORWARD MIGRATION — DO NOT REPLAY.
--
-- Canonical repository record of the V2 delta applied once to the reviewed
-- hosted target. This is forward-only and must not be replayed.
--
-- It was prepared for a target independently verified to contain the
-- 0010 rebuilt foundation and the schema effects of proposals 0011 and 0012.
-- It does not insert migration-ledger history and must not be replayed against
-- a target where these V2 objects already exist.
--
-- This migration preserves all legacy rows, existing rebuilt rows, RLS policies,
-- and shared catalogue rows. It adds only V2-specific schema, catalogue
-- entries, installer behaviour, and V2-aware snapshot/RPC replacements.
begin;

-- A JSON document is used only for the set-specific portion of a prescription.
-- The scalar rebuilt fields remain the compatibility summary.  These checks
-- deliberately reject unknown keys so a typo cannot silently change a V2 set.
create or replace function public.valid_v2_working_set_prescriptions(p_value jsonb)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_item jsonb;
  v_key text;
  v_expected_set integer := 1;
  v_technical_failure boolean;
  v_rep_min numeric;
  v_rep_max numeric;
  v_rir_min numeric;
  v_rir_max numeric;
  v_rest_min numeric;
  v_rest_max numeric;
begin
  if jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) < 1 or jsonb_array_length(p_value) > 12 then
    return false;
  end if;

  for v_item in select value from jsonb_array_elements(p_value) loop
    if jsonb_typeof(v_item) <> 'object' then return false; end if;
    for v_key in select jsonb_object_keys(v_item) loop
      if v_key not in ('setNumber', 'repMin', 'repMax', 'rirMin', 'rirMax', 'restMinSeconds', 'restMaxSeconds', 'technicalFailure', 'loadInstruction', 'techniqueInstruction') then
        return false;
      end if;
    end loop;
    if jsonb_typeof(v_item -> 'setNumber') <> 'number' or (v_item ->> 'setNumber')::integer <> v_expected_set then return false; end if;
    v_expected_set := v_expected_set + 1;
    if jsonb_typeof(v_item -> 'technicalFailure') <> 'boolean' then return false; end if;
    v_technical_failure := (v_item ->> 'technicalFailure')::boolean;
    if (v_item -> 'loadInstruction') is not null and jsonb_typeof(v_item -> 'loadInstruction') <> 'null' and (jsonb_typeof(v_item -> 'loadInstruction') <> 'string' or char_length(v_item ->> 'loadInstruction') > 1000) then return false; end if;
    if (v_item -> 'techniqueInstruction') is not null and jsonb_typeof(v_item -> 'techniqueInstruction') <> 'null' and (jsonb_typeof(v_item -> 'techniqueInstruction') <> 'string' or char_length(v_item ->> 'techniqueInstruction') > 1000) then return false; end if;
    if (v_item -> 'restMinSeconds') is null or (v_item -> 'restMaxSeconds') is null then return false; end if;
    if jsonb_typeof(v_item -> 'restMinSeconds') = 'null' and jsonb_typeof(v_item -> 'restMaxSeconds') = 'null' then
      null;
    elsif jsonb_typeof(v_item -> 'restMinSeconds') = 'number' and jsonb_typeof(v_item -> 'restMaxSeconds') = 'number' then
      v_rest_min := (v_item ->> 'restMinSeconds')::numeric; v_rest_max := (v_item ->> 'restMaxSeconds')::numeric;
      if v_rest_min <> trunc(v_rest_min) or v_rest_max <> trunc(v_rest_max) or v_rest_min < 30 or v_rest_max < v_rest_min or v_rest_max > 900 then return false; end if;
    else return false;
    end if;
    if v_technical_failure then
      if jsonb_typeof(v_item -> 'repMin') <> 'null' or jsonb_typeof(v_item -> 'repMax') <> 'null' or jsonb_typeof(v_item -> 'rirMin') <> 'null' or jsonb_typeof(v_item -> 'rirMax') <> 'null' then return false; end if;
    else
      if jsonb_typeof(v_item -> 'repMin') <> 'number' or jsonb_typeof(v_item -> 'repMax') <> 'number' or jsonb_typeof(v_item -> 'rirMin') <> 'number' or jsonb_typeof(v_item -> 'rirMax') <> 'number' then return false; end if;
      v_rep_min := (v_item ->> 'repMin')::numeric; v_rep_max := (v_item ->> 'repMax')::numeric; v_rir_min := (v_item ->> 'rirMin')::numeric; v_rir_max := (v_item ->> 'rirMax')::numeric;
      if v_rep_min <> trunc(v_rep_min) or v_rep_max <> trunc(v_rep_max) or v_rep_min < 1 or v_rep_max < v_rep_min or v_rep_max > 100 or v_rir_min < 0 or v_rir_max < v_rir_min or v_rir_max > 10 then return false; end if;
    end if;
  end loop;
  return true;
end;
$$;

alter table public.training_programs
  add column if not exists programme_guidance jsonb not null default '[]'::jsonb,
  add constraint training_programs_programme_guidance_array
    check (jsonb_typeof(programme_guidance) = 'array') not valid;

-- The rebuilt scalar prescription remains the compatibility summary. V2's
-- set-specific prescription is stored as JSON because one exercise can have
-- different reps, RIR, rest, load instructions and techniques on each set.
alter table public.training_slot_exercises
  add column if not exists prescription_label text,
  add column if not exists execution_cue text,
  add column if not exists working_set_prescriptions jsonb not null default '[]'::jsonb,
  add constraint training_slot_exercises_working_set_prescriptions_shape
    check (working_set_prescriptions = '[]'::jsonb or public.valid_v2_working_set_prescriptions(working_set_prescriptions)) not valid;

alter table public.training_session_exercises
  add column if not exists prescription_label text,
  add column if not exists execution_cue text,
  add column if not exists working_set_prescriptions jsonb,
  add column if not exists original_prescription_label text,
  add column if not exists original_execution_cue text,
  add column if not exists original_working_set_prescriptions jsonb,
  add constraint training_session_exercises_working_set_prescriptions_shape
    check (working_set_prescriptions is null or working_set_prescriptions = '[]'::jsonb or public.valid_v2_working_set_prescriptions(working_set_prescriptions)) not valid,
  add constraint training_session_exercises_original_working_set_prescriptions_shape
    check (original_working_set_prescriptions is null or original_working_set_prescriptions = '[]'::jsonb or public.valid_v2_working_set_prescriptions(original_working_set_prescriptions)) not valid;

-- Add only catalogue entries that have no faithful existing canonical record.
-- Existing catalogue rows and muscle mappings are neither renamed nor removed.
insert into public.exercise_library (
  slug, display_name, equipment, movement_pattern, exercise_type, laterality,
  logging_unit, default_sets, default_rep_min, default_rep_max, default_rir,
  default_rest_seconds, progression_method
) values
  ('smith-machine-squat', 'Smith Machine Squat', array['smith machine'], 'squat', 'compound', 'bilateral', 'external_load_kg', 4, 6, 10, 1, 180, 'double_progression'),
  ('walking-lunge', 'Dumbbell Walking Lunge', array['dumbbells'], 'split_squat', 'compound', 'alternating', 'external_load_kg', 3, 8, 10, 1, 120, 'double_progression'),
  ('low-incline-cable-fly', 'Low-Incline Cable Chest Fly', array['cable machine', 'adjustable bench'], 'horizontal_press', 'isolation', 'bilateral', 'external_load_kg', 3, 12, 15, 1, 90, 'double_progression'),
  ('lean-away-cable-lateral-raise', 'Lean-Away Cable Lateral Raise', array['cable machine'], 'lateral_raise', 'isolation', 'unilateral', 'external_load_kg', 4, 12, 15, 1, 90, 'double_progression'),
  ('machine-curl', 'Machine Curl', array['curl machine'], 'elbow_flexion', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 12, 1, 90, 'double_progression'),
  ('hanging-leg-raise', 'Hanging Leg Raise', array['pull-up bar'], 'trunk_flexion', 'isolation', 'bilateral', 'bodyweight', 3, 12, 15, 1, 60, 'bodyweight_reps')
on conflict (slug) do nothing;

with mappings(exercise_slug, muscle_name, contribution, volume_credit) as (
  values
    ('smith-machine-squat', 'quads', 'primary', 1.0::numeric), ('smith-machine-squat', 'glutes', 'secondary', 0.5::numeric),
    ('walking-lunge', 'quads', 'primary', 1.0::numeric), ('walking-lunge', 'glutes', 'secondary', 0.5::numeric),
    ('low-incline-cable-fly', 'upper_chest', 'primary', 1.0::numeric), ('low-incline-cable-fly', 'anterior_delts', 'secondary', 0.25::numeric),
    ('lean-away-cable-lateral-raise', 'lateral_delts', 'primary', 1.0::numeric),
    ('machine-curl', 'biceps', 'primary', 1.0::numeric),
    ('hanging-leg-raise', 'abs', 'primary', 1.0::numeric)
)
insert into public.exercise_library_muscles(exercise_id, muscle_name, contribution, volume_credit)
select exercise.id, mappings.muscle_name, mappings.contribution, mappings.volume_credit
from mappings join public.exercise_library exercise on exercise.slug = mappings.exercise_slug
on conflict (exercise_id, muscle_name) do nothing;

-- The source prescription intentionally uses RIR/rest ranges and sometimes
-- gives no ordinary between-set rest.  Convert the compact authoring form
-- below to the strict persisted contract at installation time.  Intensity
-- segments (for example a 10-second rest-pause) remain instructions within a
-- working set, not additional ordinary working sets.
create or replace function public.normalise_v2_working_set_prescriptions(
  p_label text, p_value jsonb
)
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $$
  select jsonb_agg(
    case when (item ->> 'setNumber')::integer = 3
        and p_label in ('Hanging Leg Raises', 'Hanging Knee Raises') then
      jsonb_build_object(
        'setNumber', (item ->> 'setNumber')::integer,
        'repMin', null, 'repMax', null, 'rirMin', null, 'rirMax', null,
        'restMinSeconds', null, 'restMaxSeconds', null,
        'technicalFailure', true,
        'loadInstruction', item -> 'loadInstruction',
        'techniqueInstruction', item -> 'techniqueInstruction'
      )
    else jsonb_build_object(
      'setNumber', (item ->> 'setNumber')::integer,
      'repMin', (item ->> 'repMin')::integer,
      'repMax', (item ->> 'repMax')::integer,
      'rirMin', case
        when (p_label, (item ->> 'setNumber')::integer) in (
          ('Chest-Supported Cable or Machine Row — elbows flared approximately 45°',3), ('Incline Bayesian Cable Curls',1), ('Incline Bayesian Cable Curls',2), ('Single-Arm Overhead Cable Triceps Extensions',1), ('Single-Arm Overhead Cable Triceps Extensions',2), ('Leg Extensions',1), ('Leg Extensions',2), ('Kneeling Cable Rope Crunches',2), ('Flat Dumbbell Press',1), ('Flat Dumbbell Press',2), ('Flat Dumbbell Press',3), ('Weighted Dips',1), ('Weighted Dips',2), ('Weighted Dips',3), ('Reverse Pec Deck',1), ('Reverse Pec Deck',2), ('Reverse Pec Deck',3), ('Rear-Delt Cable Flyes',1), ('Rear-Delt Cable Flyes',2), ('Rear-Delt Cable Flyes',3), ('Incline Dumbbell Hammer Curls',1), ('Incline Dumbbell Hammer Curls',2), ('Cable Rope Triceps Pushdowns',1), ('Cable Rope Triceps Pushdowns',2), ('Dumbbell Walking Lunges',1), ('Dumbbell Walking Lunges',2), ('Dumbbell Walking Lunges',3), ('Bulgarian Split Squats',1), ('Bulgarian Split Squats',2), ('Bulgarian Split Squats',3), ('Lying Leg Curls',1), ('Lying Leg Curls',2), ('Seated Leg Curls',1), ('Seated Leg Curls',2), ('Low-Incline Cable Chest Flyes',1), ('Low-Incline Cable Chest Flyes',2), ('Lean-Away Cable Lateral Raises',1), ('Lean-Away Cable Lateral Raises',2), ('Lean-Away Cable Lateral Raises',3), ('Standing Cable Lateral Raises',1), ('Standing Cable Lateral Raises',2), ('Standing Cable Lateral Raises',3), ('Face Pulls',1), ('Face Pulls',2), ('Cable Rear-Delt Crossovers',1), ('Cable Rear-Delt Crossovers',2), ('EZ-Bar Preacher Curls',1), ('EZ-Bar Preacher Curls',2), ('Machine Curls',1), ('Machine Curls',2), ('Cross-Cable Overhead Triceps Extensions',1), ('Cross-Cable Overhead Triceps Extensions',2)
        ) then 0
        when (p_label, (item ->> 'setNumber')::integer) in (('Barbell or Dumbbell Romanian Deadlifts',1), ('Barbell or Dumbbell Romanian Deadlifts',2), ('Seated Wrist Curls',1), ('Seated Wrist Curls',2), ('Reverse Wrist Curls',1), ('Reverse Wrist Curls',2)) then 1
        else (item ->> 'rirTarget')::numeric end,
      'rirMax', case
        when (p_label, (item ->> 'setNumber')::integer) in (
          ('Chest-Supported Cable or Machine Row — elbows flared approximately 45°',3), ('Incline Bayesian Cable Curls',1), ('Incline Bayesian Cable Curls',2), ('Single-Arm Overhead Cable Triceps Extensions',1), ('Single-Arm Overhead Cable Triceps Extensions',2), ('Leg Extensions',1), ('Leg Extensions',2), ('Kneeling Cable Rope Crunches',2), ('Flat Dumbbell Press',1), ('Flat Dumbbell Press',2), ('Flat Dumbbell Press',3), ('Weighted Dips',1), ('Weighted Dips',2), ('Weighted Dips',3), ('Reverse Pec Deck',1), ('Reverse Pec Deck',2), ('Reverse Pec Deck',3), ('Rear-Delt Cable Flyes',1), ('Rear-Delt Cable Flyes',2), ('Rear-Delt Cable Flyes',3), ('Incline Dumbbell Hammer Curls',1), ('Incline Dumbbell Hammer Curls',2), ('Cable Rope Triceps Pushdowns',1), ('Cable Rope Triceps Pushdowns',2), ('Dumbbell Walking Lunges',1), ('Dumbbell Walking Lunges',2), ('Dumbbell Walking Lunges',3), ('Bulgarian Split Squats',1), ('Bulgarian Split Squats',2), ('Bulgarian Split Squats',3), ('Lying Leg Curls',1), ('Lying Leg Curls',2), ('Seated Leg Curls',1), ('Seated Leg Curls',2), ('Low-Incline Cable Chest Flyes',1), ('Low-Incline Cable Chest Flyes',2), ('Lean-Away Cable Lateral Raises',1), ('Lean-Away Cable Lateral Raises',2), ('Lean-Away Cable Lateral Raises',3), ('Standing Cable Lateral Raises',1), ('Standing Cable Lateral Raises',2), ('Standing Cable Lateral Raises',3), ('Face Pulls',1), ('Face Pulls',2), ('Cable Rear-Delt Crossovers',1), ('Cable Rear-Delt Crossovers',2), ('EZ-Bar Preacher Curls',1), ('EZ-Bar Preacher Curls',2), ('Machine Curls',1), ('Machine Curls',2), ('Cross-Cable Overhead Triceps Extensions',1), ('Cross-Cable Overhead Triceps Extensions',2)
        ) then 1
        when (p_label, (item ->> 'setNumber')::integer) in (('Barbell or Dumbbell Romanian Deadlifts',1), ('Barbell or Dumbbell Romanian Deadlifts',2), ('Seated Wrist Curls',1), ('Seated Wrist Curls',2), ('Reverse Wrist Curls',1), ('Reverse Wrist Curls',2)) then 2
        else (item ->> 'rirTarget')::numeric end,
      'restMinSeconds', case
        when p_label in ('Seated Wrist Curls', 'Reverse Wrist Curls') then 60
        when (p_label, (item ->> 'setNumber')::integer) in (
          ('Low-Incline Dumbbell Press — 15–30°', 4), ('Neutral-Grip Lat Pulldown', 3), ('Behind-the-Back Cable Lateral Raises', 4), ('Incline Bayesian Cable Curls', 3), ('Single-Arm Overhead Cable Triceps Extensions', 3), ('Heels-Elevated Smith Machine Squats', 1), ('Heels-Elevated Smith Machine Squats', 2), ('Heels-Elevated Barbell Squats', 1), ('Heels-Elevated Barbell Squats', 2), ('Leg Extensions', 3), ('Seated Calf Raises', 4), ('Standing Calf Raises', 4), ('Kneeling Cable Rope Crunches', 3), ('High-Incline Dumbbell Press', 1), ('High-Incline Dumbbell Press', 2), ('Wide-Grip Lat Pulldown', 3), ('Reverse Pec Deck', 4), ('Rear-Delt Cable Flyes', 4), ('Incline Dumbbell Hammer Curls', 3), ('Cable Rope Triceps Pushdowns', 3), ('Lying Leg Curls', 3), ('Seated Leg Curls', 3), ('Standing Single-Leg Calf Raises', 4), ('Hanging Leg Raises', 3), ('Hanging Knee Raises', 3), ('Low-Incline Cable Chest Flyes', 3), ('Lean-Away Cable Lateral Raises', 4), ('Standing Cable Lateral Raises', 4), ('Face Pulls', 3), ('Cable Rear-Delt Crossovers', 3), ('EZ-Bar Preacher Curls', 3), ('Machine Curls', 3), ('Cross-Cable Overhead Triceps Extensions', 3)
        ) then null
        else (item ->> 'restSeconds')::integer end,
      'restMaxSeconds', case
        when p_label in ('Seated Wrist Curls', 'Reverse Wrist Curls') then 90
        when (p_label, (item ->> 'setNumber')::integer) in (
          ('Low-Incline Dumbbell Press — 15–30°', 4), ('Neutral-Grip Lat Pulldown', 3), ('Behind-the-Back Cable Lateral Raises', 4), ('Incline Bayesian Cable Curls', 3), ('Single-Arm Overhead Cable Triceps Extensions', 3), ('Heels-Elevated Smith Machine Squats', 1), ('Heels-Elevated Smith Machine Squats', 2), ('Heels-Elevated Barbell Squats', 1), ('Heels-Elevated Barbell Squats', 2), ('Leg Extensions', 3), ('Seated Calf Raises', 4), ('Standing Calf Raises', 4), ('Kneeling Cable Rope Crunches', 3), ('High-Incline Dumbbell Press', 1), ('High-Incline Dumbbell Press', 2), ('Wide-Grip Lat Pulldown', 3), ('Reverse Pec Deck', 4), ('Rear-Delt Cable Flyes', 4), ('Incline Dumbbell Hammer Curls', 3), ('Cable Rope Triceps Pushdowns', 3), ('Lying Leg Curls', 3), ('Seated Leg Curls', 3), ('Standing Single-Leg Calf Raises', 4), ('Hanging Leg Raises', 3), ('Hanging Knee Raises', 3), ('Low-Incline Cable Chest Flyes', 3), ('Lean-Away Cable Lateral Raises', 4), ('Standing Cable Lateral Raises', 4), ('Face Pulls', 3), ('Cable Rear-Delt Crossovers', 3), ('EZ-Bar Preacher Curls', 3), ('Machine Curls', 3), ('Cross-Cable Overhead Triceps Extensions', 3)
        ) then null
        else (item ->> 'restSeconds')::integer end,
      'technicalFailure', false,
      'loadInstruction', item -> 'loadInstruction',
      'techniqueInstruction', item -> 'techniqueInstruction'
    ) end order by ordinal
  )
  from jsonb_array_elements(p_value) with ordinality as source(item, ordinal);
$$;

create or replace function public.install_vinesh_hypertrophy_v2_program()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_program_id uuid;
  v_program_active boolean;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':v2-programme-install', 0));

  select id, is_active into v_program_id, v_program_active
  from public.training_programs
  where user_id = v_user_id and name = 'Vinesh Hypertrophy Training V2';
  if v_program_id is not null then
    if v_program_active then return v_program_id; end if;
    raise exception 'An inactive V2 programme already exists; reactivate it only through the approved migration flow rather than creating another copy';
  end if;

  if exists (select 1 from public.training_programs where user_id = v_user_id and is_active) then
    raise exception 'An active rebuilt training programme already exists; reset or deactivate it through the approved migration flow before installing V2';
  end if;

  insert into public.training_programs(user_id, name, start_date, is_active, programme_guidance)
  values (v_user_id, 'Vinesh Hypertrophy Training V2', current_date, true, jsonb_build_array(
    'Double progression: keep the prescribed load until the top of the applicable rep range is achieved across the relevant working sets with clean technique; then increase by the smallest practical increment and build reps again.',
    'Use a controlled eccentric of approximately 2–3 seconds on every movement.',
    'Warm-up sets are separate from prescribed working sets and do not count as additional hypertrophy work.',
    'Preserve prescribed rest intervals and intensity techniques; do not add unplanned sets, drop sets, rest-pause sets, or failure work.',
    'If fatigue accumulates, reduce optional intensity techniques before reducing working-set volume; do not train through persistent or worsening pain.'
  ))
  returning id into v_program_id;

  insert into public.training_program_slots(program_id, weekday, name, training_intent, order_index) values
    (v_program_id, 1, 'Upper A', 'Upper-chest shelf, lat sweep and arms', 1),
    (v_program_id, 2, 'Lower A', 'Quad sweep, posterior chain and loaded abdominal work', 2),
    (v_program_id, 4, 'Upper B', 'Three-dimensional delts, upper back, chest and arms', 3),
    (v_program_id, 5, 'Lower B', 'Hamstring tie-ins, unilateral legs, calves and abdominal development', 4),
    (v_program_id, 6, 'Specialization', 'Shoulder caps, upper-chest shelf, arms and forearms', 5);

  with options(slot_name, role_key, exercise_slug, is_default, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, prescription_label, execution_cue, working_set_prescriptions) as (
    values
      ('Upper A','low-incline-dumbbell-press','incline-dumbbell-press',true,1,4,6,12,0.0,150,2.0,'Low-Incline Dumbbell Press — 15–30°','Drive the upper arm across the clavicular chest fibres with controlled form.', $v2$[{"setNumber":1,"repMin":12,"repMax":12,"rirTarget":3,"restSeconds":90,"loadInstruction":"Approximately 60% of working load.","techniqueInstruction":null},{"setNumber":2,"repMin":9,"repMax":9,"rirTarget":2,"restSeconds":120,"loadInstruction":"Approximately 80% of working load.","techniqueInstruction":null},{"setNumber":3,"repMin":6,"repMax":8,"rirTarget":1,"restSeconds":150,"loadInstruction":"Working load.","techniqueInstruction":null},{"setNumber":4,"repMin":8,"repMax":10,"rirTarget":0,"restSeconds":150,"loadInstruction":"Reduce load by 15%.","techniqueInstruction":"Then perform 3–5 bottom-half lengthened partials."}]$v2$::jsonb),
      ('Upper A','neutral-grip-lat-pulldown','lat-pulldown',true,2,3,6,10,0.0,120,2.5,'Neutral-Grip Lat Pulldown','Pull through the elbows toward the hip pockets without swinging.', $v2$[{"setNumber":1,"repMin":10,"repMax":10,"rirTarget":2,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":8,"rirTarget":1,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":6,"repMax":8,"rirTarget":0,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":"To failure; rest 15 seconds, then 2–4 additional reps to failure."}]$v2$::jsonb),
      ('Upper A','chest-supported-row','chest-supported-row',true,3,3,8,10,1.0,120,2.5,'Chest-Supported Cable or Machine Row — elbows flared approximately 45°',null, $v2$[{"setNumber":1,"repMin":10,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":8,"repMax":10,"rirTarget":0,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null}]$v2$::jsonb),
      ('Upper A','behind-back-cable-lateral-raise','cable-lateral-raise',true,4,4,10,15,0.0,90,1.0,'Behind-the-Back Cable Lateral Raises','Push outward toward the walls; avoid turning the movement into a shrug.', $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":12,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":4,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 25% and continue to failure; reduce by another 25% and continue to final failure."}]$v2$::jsonb),
      ('Upper A','incline-bayesian-cable-curl','cable-curl',true,5,3,10,12,0.0,90,2.5,'Incline Bayesian Cable Curls',null, $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; rest 10 seconds, then 3–4 additional reps."}]$v2$::jsonb),
      ('Upper A','single-arm-overhead-cable-triceps-extension','overhead-cable-triceps-extension',true,6,3,10,12,0.0,90,2.5,'Single-Arm Overhead Cable Triceps Extensions',null, $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 30%, then 4–6 reps to failure."}]$v2$::jsonb),
      ('Lower A','heels-elevated-squat','smith-machine-squat',true,1,4,6,10,1.0,180,2.5,'Heels-Elevated Smith Machine Squats',null, $v2$[{"setNumber":1,"repMin":10,"repMax":10,"rirTarget":3,"restSeconds":180,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":8,"rirTarget":2,"restSeconds":180,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":6,"repMax":8,"rirTarget":1,"restSeconds":180,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":4,"repMin":6,"repMax":8,"rirTarget":1,"restSeconds":180,"loadInstruction":null,"techniqueInstruction":null}]$v2$::jsonb),
      ('Lower A','heels-elevated-squat','back-squat',false,1,4,6,10,1.0,180,2.5,'Heels-Elevated Barbell Squats',null, $v2$[{"setNumber":1,"repMin":10,"repMax":10,"rirTarget":3,"restSeconds":180,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":8,"rirTarget":2,"restSeconds":180,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":6,"repMax":8,"rirTarget":1,"restSeconds":180,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":4,"repMin":6,"repMax":8,"rirTarget":1,"restSeconds":180,"loadInstruction":null,"techniqueInstruction":null}]$v2$::jsonb),
      ('Lower A','romanian-deadlift','romanian-deadlift',true,2,3,8,10,1.0,150,2.5,'Barbell or Dumbbell Romanian Deadlifts',null, $v2$[{"setNumber":1,"repMin":10,"repMax":10,"rirTarget":2,"restSeconds":150,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":8,"rirTarget":2,"restSeconds":150,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":8,"repMax":8,"rirTarget":1,"restSeconds":150,"loadInstruction":"Top set.","techniqueInstruction":null}]$v2$::jsonb),
      ('Lower A','leg-extension','leg-extension',true,3,3,10,14,0.0,90,2.5,'Leg Extensions',null, $v2$[{"setNumber":1,"repMin":12,"repMax":14,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":14,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure with toes forward; immediately turn toes outward for 4–6 additional reps to failure; finish with 5 bottom-half partials."}]$v2$::jsonb),
      ('Lower A','calf-raise','seated-calf-raise',true,4,4,10,12,0.0,90,2.5,'Seated Calf Raises','Use a full two-second pause in the stretched bottom position.', $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":4,"repMin":12,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; rest 10 seconds, 4–6 reps; rest another 10 seconds, then final reps to failure."}]$v2$::jsonb),
      ('Lower A','calf-raise','standing-calf-raise',false,4,4,10,12,0.0,90,2.5,'Standing Calf Raises','Use a full two-second pause in the stretched bottom position.', $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":4,"repMin":12,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; rest 10 seconds, 4–6 reps; rest another 10 seconds, then final reps to failure."}]$v2$::jsonb),
      ('Lower A','kneeling-cable-rope-crunch','cable-crunch',true,5,3,10,12,0.0,60,2.5,'Kneeling Cable Rope Crunches','Flex the spine and bring the rib cage toward the pelvis instead of merely hinging at the hips.', $v2$[{"setNumber":1,"repMin":12,"repMax":12,"rirTarget":1,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":60,"loadInstruction":"Heavy reps.","techniqueInstruction":"To failure; reduce load by 30%, then 8 reps with deep spinal flexion."}]$v2$::jsonb),
      ('Upper B','high-incline-dumbbell-press','incline-dumbbell-press',true,1,3,6,10,1.0,150,2.0,'High-Incline Dumbbell Press',null, $v2$[{"setNumber":1,"repMin":10,"repMax":10,"rirTarget":2,"restSeconds":150,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":8,"rirTarget":1,"restSeconds":150,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":6,"repMax":8,"rirTarget":1,"restSeconds":150,"loadInstruction":null,"techniqueInstruction":null}]$v2$::jsonb),
      ('Upper B','wide-grip-lat-pulldown','lat-pulldown',true,2,3,8,10,0.0,120,2.5,'Wide-Grip Lat Pulldown',null, $v2$[{"setNumber":1,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":8,"repMax":8,"rirTarget":0,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 25%, then 4–6 reps to failure."}]$v2$::jsonb),
      ('Upper B','flat-press','flat-dumbbell-press',true,3,3,8,10,0.0,120,2.0,'Flat Dumbbell Press',null, $v2$[{"setNumber":1,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":8,"repMax":10,"rirTarget":0,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null}]$v2$::jsonb),
      ('Upper B','flat-press','weighted-dip',false,3,3,8,10,0.0,120,2.5,'Weighted Dips',null, $v2$[{"setNumber":1,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":8,"repMax":10,"rirTarget":0,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null}]$v2$::jsonb),
      ('Upper B','rear-delt-fly','reverse-pec-deck',true,4,4,12,15,0.0,90,2.5,'Reverse Pec Deck',null, $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":4,"repMin":15,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; rest 10 seconds, then 5 additional reps to failure."}]$v2$::jsonb),
      ('Upper B','rear-delt-fly','cable-rear-delt-fly',false,4,4,12,15,0.0,90,1.0,'Rear-Delt Cable Flyes',null, $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":4,"repMin":15,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; rest 10 seconds, then 5 additional reps to failure."}]$v2$::jsonb),
      ('Upper B','incline-dumbbell-hammer-curl','hammer-curl',true,5,3,10,12,0.0,90,2.0,'Incline Dumbbell Hammer Curls',null, $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce each dumbbell by 3 kg and continue to total failure."}]$v2$::jsonb),
      ('Upper B','cable-rope-triceps-pushdown','cable-triceps-pressdown',true,6,3,10,12,0.0,90,2.5,'Cable Rope Triceps Pushdowns',null, $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 25%, perform 6 reps to failure, then hold a three-second isometric lockout on the final rep."}]$v2$::jsonb),
      ('Lower B','romanian-deadlift','romanian-deadlift',true,1,3,6,8,1.0,150,2.5,'Dumbbell or Barbell Romanian Deadlifts',null, $v2$[{"setNumber":1,"repMin":8,"repMax":8,"rirTarget":2,"restSeconds":120,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":6,"repMax":8,"rirTarget":1,"restSeconds":150,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":6,"repMax":8,"rirTarget":1,"restSeconds":150,"loadInstruction":null,"techniqueInstruction":null}]$v2$::jsonb),
      ('Lower B','unilateral-leg','walking-lunge',true,2,3,8,10,0.0,120,2.0,'Dumbbell Walking Lunges',null, $v2$[{"setNumber":1,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":"Per leg.","techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":"Per leg.","techniqueInstruction":null},{"setNumber":3,"repMin":8,"repMax":10,"rirTarget":0,"restSeconds":120,"loadInstruction":"Per leg.","techniqueInstruction":null}]$v2$::jsonb),
      ('Lower B','unilateral-leg','bulgarian-split-squat',false,2,3,8,10,0.0,120,2.0,'Bulgarian Split Squats',null, $v2$[{"setNumber":1,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":"Per leg.","techniqueInstruction":null},{"setNumber":2,"repMin":8,"repMax":10,"rirTarget":1,"restSeconds":120,"loadInstruction":"Per leg.","techniqueInstruction":null},{"setNumber":3,"repMin":8,"repMax":10,"rirTarget":0,"restSeconds":120,"loadInstruction":"Per leg.","techniqueInstruction":null}]$v2$::jsonb),
      ('Lower B','leg-curl','lying-leg-curl',true,3,3,10,12,0.0,90,2.5,'Lying Leg Curls',null, $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; rest 10 seconds, perform 3 additional reps, then 4 lengthened partials in the stretched position."}]$v2$::jsonb),
      ('Lower B','leg-curl','seated-leg-curl',false,3,3,10,12,0.0,90,2.5,'Seated Leg Curls',null, $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; rest 10 seconds, perform 3 additional reps, then 4 lengthened partials in the stretched position."}]$v2$::jsonb),
      ('Lower B','single-leg-calf-raise','standing-calf-raise',true,4,4,12,15,0.0,90,2.5,'Standing Single-Leg Calf Raises',null, $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":"Per leg.","techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":"Per leg.","techniqueInstruction":null},{"setNumber":3,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":"Per leg.","techniqueInstruction":null},{"setNumber":4,"repMin":15,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":"Single-leg bodyweight reps.","techniqueInstruction":"To failure; immediately switch to two-leg bodyweight raises for 8 additional reps."}]$v2$::jsonb),
      ('Lower B','hanging-leg-raise','hanging-leg-raise',true,5,3,12,15,0.0,60,null,'Hanging Leg Raises','Use controlled posterior pelvic tilt rather than swinging.', $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":1,"repMax":200,"rirTarget":0,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":"Maximum clean reps, bringing the pelvis toward the chest, until technical failure."}]$v2$::jsonb),
      ('Lower B','hanging-leg-raise','hanging-knee-raise',false,5,3,12,15,0.0,60,null,'Hanging Knee Raises','Use controlled posterior pelvic tilt rather than swinging.', $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":1,"repMax":200,"rirTarget":0,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":"Maximum clean reps, bringing the pelvis toward the chest, until technical failure."}]$v2$::jsonb),
      ('Specialization','low-incline-cable-chest-fly','low-incline-cable-fly',true,1,3,12,15,0.0,90,1.0,'Low-Incline Cable Chest Flyes',null, $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":12,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 25%, then perform 6–8 reps to failure."}]$v2$::jsonb),
      ('Specialization','cable-lateral-raise','lean-away-cable-lateral-raise',true,2,4,12,15,0.0,90,1.0,'Lean-Away Cable Lateral Raises',null, $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":4,"repMin":12,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 20% and continue to failure; reduce by another 20% and continue to failure; reduce by another 20% and finish with a five-second isometric hold at the top."}]$v2$::jsonb),
      ('Specialization','cable-lateral-raise','cable-lateral-raise',false,2,4,12,15,0.0,90,1.0,'Standing Cable Lateral Raises',null, $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":4,"repMin":12,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 20% and continue to failure; reduce by another 20% and continue to failure; reduce by another 20% and finish with a five-second isometric hold at the top."}]$v2$::jsonb),
      ('Specialization','rear-delt','face-pull',true,3,3,12,15,0.0,90,2.5,'Face Pulls',null, $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":12,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; rest 10 seconds, then perform 4–5 additional reps."}]$v2$::jsonb),
      ('Specialization','rear-delt','cable-rear-delt-fly',false,3,3,12,15,0.0,90,1.0,'Cable Rear-Delt Crossovers',null, $v2$[{"setNumber":1,"repMin":12,"repMax":15,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":15,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":12,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; rest 10 seconds, then perform 4–5 additional reps."}]$v2$::jsonb),
      ('Specialization','preacher-curl','ez-bar-curl',true,4,3,10,12,0.0,90,2.5,'EZ-Bar Preacher Curls',null, $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 30%, then perform 5–6 reps to failure."}]$v2$::jsonb),
      ('Specialization','preacher-curl','machine-curl',false,4,3,10,12,0.0,90,2.5,'Machine Curls',null, $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 30%, then perform 5–6 reps to failure."}]$v2$::jsonb),
      ('Specialization','cross-cable-overhead-triceps-extension','overhead-cable-triceps-extension',true,5,3,10,12,0.0,90,2.5,'Cross-Cable Overhead Triceps Extensions',null, $v2$[{"setNumber":1,"repMin":10,"repMax":12,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":10,"repMax":12,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":3,"repMin":10,"repMax":10,"rirTarget":0,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":"To failure; reduce load by 25%, perform 5 reps to failure, then 4 overhead stretch partials."}]$v2$::jsonb),
      ('Specialization','seated-wrist-curl','wrist-curl',true,6,2,12,20,1.0,60,1.0,'Seated Wrist Curls','Use controlled wrist flexion without bouncing or forcing the joint.', $v2$[{"setNumber":1,"repMin":12,"repMax":20,"rirTarget":2,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":12,"repMax":20,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null}]$v2$::jsonb),
      ('Specialization','reverse-wrist-curl','reverse-wrist-curl',true,7,2,15,25,1.0,60,1.0,'Reverse Wrist Curls','Use controlled movement and comfortable wrist range.', $v2$[{"setNumber":1,"repMin":15,"repMax":25,"rirTarget":2,"restSeconds":60,"loadInstruction":null,"techniqueInstruction":null},{"setNumber":2,"repMin":15,"repMax":25,"rirTarget":1,"restSeconds":90,"loadInstruction":null,"techniqueInstruction":null}]$v2$::jsonb)
  )
  insert into public.training_slot_exercises(training_slot_id, role_key, exercise_id, is_default, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, prescription_label, execution_cue, working_set_prescriptions)
  select slot.id, options.role_key, exercise.id, options.is_default, options.order_index, options.target_sets, options.rep_min, options.rep_max, options.rir_target, options.rest_seconds, options.progression_increment_kg, options.prescription_label, options.execution_cue, public.normalise_v2_working_set_prescriptions(options.prescription_label, options.working_set_prescriptions)
  from options
  join public.training_program_slots slot on slot.program_id = v_program_id and slot.name = options.slot_name
  join public.exercise_library exercise on exercise.slug = options.exercise_slug;

  -- V2 specifies the smallest practical equipment-specific increment, not a
  -- universal kilogram value. Keep this nullable until that configuration is
  -- explicitly modelled rather than inventing an increment per exercise.
  update public.training_slot_exercises option
  set progression_increment_kg = null
  where option.training_slot_id in (
    select id from public.training_program_slots where program_id = v_program_id
  );

  return v_program_id;
end;
$$;

-- Extend the owner-reported 0011 snapshot trigger.  Original values are
-- captured only on INSERT, never reconstructed for old session rows, and are
-- never revalidated against a later-edited programme option on UPDATE.
create or replace function public.snapshot_training_session_exercise_original()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.original_training_slot_exercise_id is null and new.original_exercise_id is null
      and new.original_exercise_name_snapshot is null and new.original_target_sets is null
      and new.original_rep_min is null and new.original_rep_max is null
      and new.original_rir_target is null and new.original_rest_seconds is null then
      new.original_training_slot_exercise_id := new.training_slot_exercise_id;
      new.original_exercise_id := new.exercise_id;
      new.original_exercise_name_snapshot := new.exercise_name_snapshot;
      new.original_target_sets := new.target_sets;
      new.original_rep_min := new.rep_min;
      new.original_rep_max := new.rep_max;
      new.original_rir_target := new.rir_target;
      new.original_rest_seconds := new.rest_seconds;
      new.original_progression_increment_kg := new.progression_increment_kg;
      new.original_prescription_label := new.prescription_label;
      new.original_execution_cue := new.execution_cue;
      new.original_working_set_prescriptions := new.working_set_prescriptions;
    end if;
    if new.original_training_slot_exercise_id is not null and not exists (
      select 1
      from public.training_slot_exercises option
      join public.exercise_library exercise on exercise.id = option.exercise_id
      join public.training_sessions session on session.id = new.training_session_id
      where option.id = new.original_training_slot_exercise_id
        and option.training_slot_id = session.training_slot_id
        and option.exercise_id = new.original_exercise_id
        and exercise.display_name = new.original_exercise_name_snapshot
        and option.target_sets = new.original_target_sets
        and option.rep_min = new.original_rep_min
        and option.rep_max = new.original_rep_max
        and option.rir_target = new.original_rir_target
        and option.rest_seconds = new.original_rest_seconds
        and option.progression_increment_kg is not distinct from new.original_progression_increment_kg
        and option.prescription_label is not distinct from new.original_prescription_label
        and option.execution_cue is not distinct from new.original_execution_cue
        and option.working_set_prescriptions is not distinct from new.original_working_set_prescriptions
    ) then
      raise exception 'Original prescription must match a programme option for this session';
    end if;
  elsif new.original_training_slot_exercise_id is distinct from old.original_training_slot_exercise_id
    or new.original_exercise_id is distinct from old.original_exercise_id
    or new.original_exercise_name_snapshot is distinct from old.original_exercise_name_snapshot
    or new.original_target_sets is distinct from old.original_target_sets
    or new.original_rep_min is distinct from old.original_rep_min
    or new.original_rep_max is distinct from old.original_rep_max
    or new.original_rir_target is distinct from old.original_rir_target
    or new.original_rest_seconds is distinct from old.original_rest_seconds
    or new.original_progression_increment_kg is distinct from old.original_progression_increment_kg
    or new.original_prescription_label is distinct from old.original_prescription_label
    or new.original_execution_cue is distinct from old.original_execution_cue
    or new.original_working_set_prescriptions is distinct from old.original_working_set_prescriptions then
    raise exception 'Original prescription snapshots are immutable';
  end if;
  return new;
end;
$$;

-- Keep the approved 0012 historical-workout contract, while taking the V2
-- fields from the validated option server-side.  In particular, do not accept
-- prescription JSON from the caller: the trigger must be able to prove that
-- both the current and immutable original snapshots match that option. Legacy
-- options keep NULL prescription labels/cues and the empty JSON-array default
-- (`[]`) for working_set_prescriptions; those values are preserved unchanged.
create or replace function public.record_completed_training_session(
  p_training_slot_id uuid,
  p_occurred_on date,
  p_request_id uuid,
  p_exercises jsonb
)
returns table (id uuid, occurred_on date, completed_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_fingerprint text;
  v_existing public.training_sessions%rowtype;
  v_session_id uuid;
  v_exercise jsonb;
  v_set jsonb;
  v_session_exercise_id uuid;
  v_option record;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_occurred_on is null or p_request_id is null then raise exception 'Historical date and request ID are required'; end if;
  if p_occurred_on >= (now() at time zone 'Asia/Kuala_Lumpur')::date then raise exception 'Historical workouts must be dated before today'; end if;
  if jsonb_typeof(p_exercises) <> 'array' or jsonb_array_length(p_exercises) = 0 or jsonb_array_length(p_exercises) > 30 then raise exception 'Provide between one and thirty performed exercises'; end if;
  if not exists (select 1 from public.training_program_slots slot join public.training_programs program on program.id = slot.program_id where slot.id = p_training_slot_id and program.user_id = v_user_id and program.is_active) then raise exception 'Training slot is not available to this user'; end if;

  v_fingerprint := encode(extensions.digest(jsonb_build_object('slot', p_training_slot_id, 'occurred_on', p_occurred_on, 'exercises', p_exercises)::text, 'sha256'), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':historical-request:' || p_request_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || p_training_slot_id::text || ':' || p_occurred_on::text, 0));

  select * into v_existing from public.training_sessions session
  where session.user_id = v_user_id and session.historical_request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.training_slot_id = p_training_slot_id and v_existing.occurred_on = p_occurred_on and v_existing.historical_request_fingerprint = v_fingerprint then
      return query select v_existing.id, v_existing.occurred_on, v_existing.completed_at;
      return;
    end if;
    raise exception 'Request ID was already used for a different historical workout';
  end if;
  if exists (select 1 from public.training_sessions session where session.user_id = v_user_id and session.training_slot_id = p_training_slot_id and session.scheduled_for = p_occurred_on) then
    raise exception 'A workout already exists for this programme slot and date';
  end if;

  for v_exercise in select value from jsonb_array_elements(p_exercises) loop
    select option.*, library.display_name into v_option
    from public.training_slot_exercises option join public.exercise_library library on library.id = option.exercise_id
    where option.id = nullif(v_exercise->>'training_slot_exercise_id', '')::uuid and option.training_slot_id = p_training_slot_id;
    if v_option.id is null or jsonb_typeof(v_exercise->'sets') <> 'array' or jsonb_array_length(v_exercise->'sets') = 0 then raise exception 'Each historical exercise must be a permitted option with completed sets'; end if;
    if (select count(*) from jsonb_array_elements(p_exercises) duplicate join public.training_slot_exercises other on other.id = nullif(duplicate.value->>'training_slot_exercise_id', '')::uuid where other.role_key = v_option.role_key) <> 1 then raise exception 'Only one alternative may be recorded per programme role'; end if;
  end loop;

  insert into public.training_sessions (user_id, training_slot_id, scheduled_for, started_at, completed_at, occurred_on, entry_kind, historical_request_id, historical_request_fingerprint)
  values (v_user_id, p_training_slot_id, p_occurred_on, now(), now(), p_occurred_on, 'historical', p_request_id, v_fingerprint)
  returning public.training_sessions.id into v_session_id;

  for v_exercise in select value from jsonb_array_elements(p_exercises) loop
    select option.*, library.display_name into v_option from public.training_slot_exercises option join public.exercise_library library on library.id = option.exercise_id where option.id = (v_exercise->>'training_slot_exercise_id')::uuid;
    insert into public.training_session_exercises (
      training_session_id, training_slot_exercise_id, exercise_id,
      exercise_name_snapshot, order_index, target_sets, rep_min, rep_max,
      rir_target, rest_seconds, progression_increment_kg, prescription_label,
      execution_cue, working_set_prescriptions
    ) values (
      v_session_id, v_option.id, v_option.exercise_id, v_option.display_name,
      v_option.order_index, v_option.target_sets, v_option.rep_min,
      v_option.rep_max, v_option.rir_target, v_option.rest_seconds,
      v_option.progression_increment_kg, v_option.prescription_label,
      v_option.execution_cue, v_option.working_set_prescriptions
    ) returning public.training_session_exercises.id into v_session_exercise_id;
    for v_set in select value from jsonb_array_elements(v_exercise->'sets') loop
      insert into public.training_set_logs (training_session_exercise_id, set_kind, set_number, load_kg, assistance_kg, reps, rir_actual, notes)
      values (v_session_exercise_id, v_set->>'set_kind', (v_set->>'set_number')::smallint, nullif(v_set->>'load_kg', '')::numeric, nullif(v_set->>'assistance_kg', '')::numeric, (v_set->>'reps')::smallint, nullif(v_set->>'rir_actual', '')::numeric, nullif(v_set->>'notes', ''));
    end loop;
  end loop;
  return query select session.id, session.occurred_on, session.completed_at from public.training_sessions session where session.id = v_session_id;
end;
$$;

-- Snapshot the exact V2 fields at session creation. Old session rows remain
-- null for the new fields; their historical detail cannot be invented.
create or replace function public.start_or_resume_training_session(
  p_training_slot_id uuid, p_scheduled_for date
)
returns table (id uuid, training_slot_id uuid, scheduled_for date, started_at timestamptz, completed_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare v_user_id uuid := auth.uid(); v_session public.training_sessions%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_scheduled_for is null then raise exception 'Scheduled date is required'; end if;
  if not exists (select 1 from public.training_program_slots slot join public.training_programs program on program.id = slot.program_id where slot.id = p_training_slot_id and program.user_id = v_user_id) then raise exception 'Training slot is not available to this user'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || p_training_slot_id::text, 0));
  select * into v_session from public.training_sessions session where session.user_id = v_user_id and session.training_slot_id = p_training_slot_id and session.completed_at is null order by session.started_at asc limit 1;
  if v_session.id is null then
    insert into public.training_sessions (user_id, training_slot_id, scheduled_for) values (v_user_id, p_training_slot_id, p_scheduled_for)
    on conflict on constraint training_sessions_user_id_training_slot_id_scheduled_for_key do update set updated_at = now() returning * into v_session;
  end if;
  with ranked_options as (
    select option.*, row_number() over (partition by option.role_key order by case when preference.preferred_training_slot_exercise_id = option.id then 0 when option.is_default then 1 else 2 end, option.order_index, option.id) as choice_rank
    from public.training_slot_exercises option
    left join public.training_slot_exercise_preferences preference on preference.user_id = v_user_id and preference.training_slot_id = option.training_slot_id and preference.role_key = option.role_key and preference.preferred_training_slot_exercise_id = option.id
    where option.training_slot_id = p_training_slot_id
  )
  insert into public.training_session_exercises (training_session_id, training_slot_exercise_id, exercise_id, exercise_name_snapshot, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, prescription_label, execution_cue, working_set_prescriptions)
  select v_session.id, option.id, option.exercise_id, exercise.display_name, option.order_index, option.target_sets, option.rep_min, option.rep_max, option.rir_target, option.rest_seconds, option.progression_increment_kg, option.prescription_label, option.execution_cue, option.working_set_prescriptions
  from ranked_options option join public.exercise_library exercise on exercise.id = option.exercise_id
  where option.choice_rank = 1 and not exists (
    select 1 from public.training_session_exercises existing join public.training_slot_exercises existing_option on existing_option.id = existing.training_slot_exercise_id
    where existing.training_session_id = v_session.id and existing_option.role_key = option.role_key
  ) on conflict (training_session_id, training_slot_exercise_id) do nothing;
  return query select v_session.id, v_session.training_slot_id, v_session.scheduled_for, v_session.started_at, v_session.completed_at;
end;
$$;

-- Preserve the approved 0011 audit semantics while copying the V2 snapshot
-- fields whenever a permitted pre-set alternative is confirmed.
create or replace function public.confirm_training_session_substitution(
  p_training_session_exercise_id uuid,
  p_selected_training_slot_exercise_id uuid,
  p_reason text,
  p_expected_revision integer,
  p_request_id uuid,
  p_save_as_preference boolean default false
)
returns table (id uuid, exercise_id uuid, exercise_name_snapshot text, training_slot_exercise_id uuid, selection_revision integer)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_session_exercise public.training_session_exercises%rowtype;
  v_selected public.training_slot_exercises%rowtype;
  v_existing public.training_session_exercise_substitutions%rowtype;
  v_role_key text;
  v_normalized_reason text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_request_id is null or p_expected_revision is null or p_save_as_preference is null or char_length(btrim(coalesce(p_reason, ''))) not between 1 and 400 then
    raise exception 'A valid confirmation, revision, request ID, and reason are required';
  end if;
  v_normalized_reason := btrim(p_reason);
  select se.* into v_session_exercise from public.training_session_exercises se
  join public.training_sessions s on s.id = se.training_session_id
  where se.id = p_training_session_exercise_id and s.user_id = v_user_id and s.completed_at is null for update of se;
  if v_session_exercise.id is null then raise exception 'Session exercise is unavailable'; end if;
  select * into v_existing from public.training_session_exercise_substitutions where training_session_exercise_id = p_training_session_exercise_id and request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.selected_training_slot_exercise_id <> p_selected_training_slot_exercise_id or v_existing.expected_revision <> p_expected_revision or v_existing.reason is distinct from v_normalized_reason or v_existing.save_as_preference is distinct from p_save_as_preference then raise exception 'Request ID was already used for a different substitution'; end if;
    return query select se.id, se.exercise_id, se.exercise_name_snapshot, se.training_slot_exercise_id, se.selection_revision from public.training_session_exercises se where se.id = p_training_session_exercise_id;
    return;
  end if;
  if exists (select 1 from public.training_set_logs where training_session_exercise_id = p_training_session_exercise_id) then raise exception 'Exercise selection cannot change after sets have been logged'; end if;
  if v_session_exercise.selection_revision <> p_expected_revision then raise exception 'Exercise selection changed; refresh before confirming'; end if;
  select selected.* into v_selected from public.training_slot_exercises selected
  join public.training_sessions s on s.id = v_session_exercise.training_session_id
  join public.training_slot_exercises current_option on current_option.id = v_session_exercise.training_slot_exercise_id
  where selected.id = p_selected_training_slot_exercise_id and selected.training_slot_id = s.training_slot_id and selected.role_key = current_option.role_key;
  if v_selected.id is null or v_selected.id = v_session_exercise.training_slot_exercise_id then raise exception 'Selected alternative is not available for this session role'; end if;
  select role_key into v_role_key from public.training_slot_exercises where id = v_selected.id;
  insert into public.training_session_exercise_substitutions(training_session_exercise_id, previous_training_slot_exercise_id, selected_training_slot_exercise_id, reason, expected_revision, request_id, save_as_preference)
  values (v_session_exercise.id, v_session_exercise.training_slot_exercise_id, v_selected.id, v_normalized_reason, p_expected_revision, p_request_id, p_save_as_preference);
  update public.training_session_exercises se
  set training_slot_exercise_id = v_selected.id, exercise_id = v_selected.exercise_id, exercise_name_snapshot = exercise.display_name,
      target_sets = v_selected.target_sets, rep_min = v_selected.rep_min, rep_max = v_selected.rep_max, rir_target = v_selected.rir_target,
      rest_seconds = v_selected.rest_seconds, progression_increment_kg = v_selected.progression_increment_kg,
      prescription_label = v_selected.prescription_label, execution_cue = v_selected.execution_cue,
      working_set_prescriptions = v_selected.working_set_prescriptions, selection_revision = se.selection_revision + 1
  from public.exercise_library exercise where se.id = v_session_exercise.id and exercise.id = v_selected.exercise_id;
  if p_save_as_preference then
    insert into public.training_slot_exercise_preferences(user_id, training_slot_id, role_key, preferred_training_slot_exercise_id)
    select v_user_id, s.training_slot_id, v_role_key, v_selected.id from public.training_sessions s where s.id = v_session_exercise.training_session_id
    on conflict (user_id, training_slot_id, role_key) do update set preferred_training_slot_exercise_id = excluded.preferred_training_slot_exercise_id, updated_at = now();
  end if;
  return query select se.id, se.exercise_id, se.exercise_name_snapshot, se.training_slot_exercise_id, se.selection_revision from public.training_session_exercises se where se.id = v_session_exercise.id;
end;
$$;

-- Do not revoke or alter unrelated grants as part of this programme proposal.
revoke all on function public.install_vinesh_hypertrophy_v2_program() from public, anon;
grant execute on function public.install_vinesh_hypertrophy_v2_program() to authenticated;
revoke all on function public.start_or_resume_training_session(uuid, date) from public, anon;
grant execute on function public.start_or_resume_training_session(uuid, date) to authenticated;

commit;

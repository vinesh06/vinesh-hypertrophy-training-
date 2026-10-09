-- VINESH HYPERTROPHY rebuild foundation.
-- Forward-only and non-destructive: this migration does not alter legacy training data.

create table public.exercise_library (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  display_name text not null unique check (char_length(trim(display_name)) between 1 and 120),
  description text,
  equipment text[] not null default '{}',
  movement_pattern text not null check (char_length(trim(movement_pattern)) between 1 and 60),
  exercise_type text not null check (exercise_type in ('compound', 'isolation')),
  laterality text not null check (laterality in ('bilateral', 'unilateral', 'alternating')),
  logging_unit text not null check (logging_unit in ('external_load_kg', 'bodyweight', 'assistance_kg')),
  default_sets smallint not null check (default_sets between 1 and 12),
  default_rep_min smallint not null check (default_rep_min between 1 and 100),
  default_rep_max smallint not null check (default_rep_max between default_rep_min and 100),
  default_rir numeric(3,1) not null check (default_rir between 0 and 10),
  default_rest_seconds smallint not null check (default_rest_seconds between 30 and 900),
  progression_method text not null check (progression_method in ('double_progression', 'bodyweight_reps', 'assistance_reduction')),
  created_at timestamptz not null default now()
);

create table public.exercise_library_muscles (
  exercise_id uuid not null references public.exercise_library(id) on delete cascade,
  muscle_name text not null check (muscle_name in (
    'upper_chest', 'mid_chest', 'lower_chest', 'anterior_delts', 'lateral_delts', 'rear_delts',
    'lats', 'rhomboids', 'upper_traps', 'mid_traps', 'lower_traps', 'spinal_erectors',
    'biceps', 'brachialis', 'brachioradialis', 'triceps_long_head', 'triceps_lateral_head', 'triceps_medial_head',
    'wrist_flexors', 'wrist_extensors', 'grip', 'pronation_supination',
    'quads', 'hamstrings', 'glutes', 'adductors', 'hip_abductors', 'gastrocnemius', 'soleus', 'abs', 'obliques', 'trunk_stability'
  )),
  contribution text not null check (contribution in ('primary', 'secondary')),
  volume_credit numeric(3,2) not null check (volume_credit > 0 and volume_credit <= 1),
  primary key (exercise_id, muscle_name)
);

create table public.training_programs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  start_date date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create unique index training_programs_one_active_per_user_idx
  on public.training_programs(user_id) where is_active;

create table public.training_program_slots (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.training_programs(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  name text not null check (char_length(trim(name)) between 1 and 100),
  training_intent text not null,
  order_index smallint not null check (order_index > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (program_id, weekday),
  unique (program_id, order_index)
);

create table public.training_slot_exercises (
  id uuid primary key default gen_random_uuid(),
  training_slot_id uuid not null references public.training_program_slots(id) on delete restrict,
  role_key text not null check (role_key ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  exercise_id uuid not null references public.exercise_library(id) on delete restrict,
  is_default boolean not null default false,
  order_index smallint not null check (order_index > 0),
  target_sets smallint not null check (target_sets between 1 and 12),
  rep_min smallint not null check (rep_min between 1 and 100),
  rep_max smallint not null check (rep_max between rep_min and 100),
  rir_target numeric(3,1) not null check (rir_target between 0 and 10),
  rest_seconds smallint not null check (rest_seconds between 30 and 900),
  progression_increment_kg numeric(6,2) check (progression_increment_kg > 0 and progression_increment_kg <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (training_slot_id, role_key, exercise_id)
);

create unique index training_slot_exercises_one_default_per_role_idx
  on public.training_slot_exercises(training_slot_id, role_key) where is_default;
create index training_slot_exercises_slot_order_idx
  on public.training_slot_exercises(training_slot_id, order_index);

create table public.training_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  training_slot_id uuid not null references public.training_program_slots(id) on delete restrict,
  scheduled_for date not null,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (completed_at is null or completed_at >= started_at),
  unique (user_id, training_slot_id, scheduled_for)
);

create index training_sessions_user_completed_idx
  on public.training_sessions(user_id, completed_at desc) where completed_at is not null;
create unique index training_sessions_one_active_slot_idx
  on public.training_sessions(user_id, training_slot_id) where completed_at is null;

create table public.training_session_exercises (
  id uuid primary key default gen_random_uuid(),
  training_session_id uuid not null references public.training_sessions(id) on delete cascade,
  training_slot_exercise_id uuid not null references public.training_slot_exercises(id) on delete restrict,
  exercise_id uuid not null references public.exercise_library(id) on delete restrict,
  exercise_name_snapshot text not null,
  order_index smallint not null check (order_index > 0),
  target_sets smallint not null check (target_sets between 1 and 12),
  rep_min smallint not null check (rep_min between 1 and 100),
  rep_max smallint not null check (rep_max between rep_min and 100),
  rir_target numeric(3,1) not null check (rir_target between 0 and 10),
  rest_seconds smallint not null check (rest_seconds between 30 and 900),
  progression_increment_kg numeric(6,2) check (progression_increment_kg > 0 and progression_increment_kg <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (training_session_id, order_index),
  unique (training_session_id, training_slot_exercise_id)
);

create index training_session_exercises_actual_exercise_idx
  on public.training_session_exercises(exercise_id, training_session_id);

create table public.training_set_logs (
  id uuid primary key default gen_random_uuid(),
  training_session_exercise_id uuid not null references public.training_session_exercises(id) on delete cascade,
  set_kind text not null check (set_kind in ('warmup', 'working')),
  set_number smallint not null check (set_number between 1 and 30),
  load_kg numeric(7,2) check (load_kg is null or load_kg between 0 and 2000),
  assistance_kg numeric(7,2) check (assistance_kg is null or assistance_kg between 0 and 500),
  reps smallint not null check (reps between 1 and 200),
  rir_actual numeric(3,1) check (rir_actual is null or rir_actual between 0 and 10),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint training_set_logs_one_set_per_kind unique (training_session_exercise_id, set_kind, set_number),
  check (not (load_kg is not null and assistance_kg is not null))
);

create index training_set_logs_session_exercise_idx
  on public.training_set_logs(training_session_exercise_id, set_kind, set_number);

create trigger training_programs_updated_at before update on public.training_programs for each row execute function public.set_updated_at();
create trigger training_program_slots_updated_at before update on public.training_program_slots for each row execute function public.set_updated_at();
create trigger training_slot_exercises_updated_at before update on public.training_slot_exercises for each row execute function public.set_updated_at();
create trigger training_sessions_updated_at before update on public.training_sessions for each row execute function public.set_updated_at();
create trigger training_session_exercises_updated_at before update on public.training_session_exercises for each row execute function public.set_updated_at();
create trigger training_set_logs_updated_at before update on public.training_set_logs for each row execute function public.set_updated_at();

create or replace function public.validate_training_session_exercise()
returns trigger language plpgsql set search_path = public as $$
declare
  session_slot uuid;
  selected_exercise uuid;
  selected_name text;
begin
  if tg_op = 'UPDATE'
    and (new.training_slot_exercise_id is distinct from old.training_slot_exercise_id
      or new.exercise_id is distinct from old.exercise_id)
    and exists (
      select 1 from public.training_set_logs
      where training_session_exercise_id = old.id
    ) then
    raise exception 'Exercise selection cannot change after sets have been logged';
  end if;

  select training_slot_id into session_slot from public.training_sessions where id = new.training_session_id;
  select tse.exercise_id, el.display_name into selected_exercise, selected_name
  from public.training_slot_exercises tse
  join public.exercise_library el on el.id = tse.exercise_id
  where tse.id = new.training_slot_exercise_id;
  if session_slot is null or selected_exercise is null then
    raise exception 'Session and selected exercise must exist';
  end if;
  if not exists (
    select 1 from public.training_slot_exercises
    where id = new.training_slot_exercise_id and training_slot_id = session_slot
  ) then
    raise exception 'Selected exercise does not belong to this training slot';
  end if;
  if new.exercise_id <> selected_exercise then
    raise exception 'Actual exercise must match the selected slot alternative';
  end if;
  if new.exercise_name_snapshot <> selected_name then
    raise exception 'Exercise name snapshot must match the selected exercise';
  end if;
  if exists (
    select 1
    from public.training_session_exercises existing
    join public.training_slot_exercises existing_option
      on existing_option.id = existing.training_slot_exercise_id
    join public.training_slot_exercises selected_option
      on selected_option.id = new.training_slot_exercise_id
    where existing.training_session_id = new.training_session_id
      and existing.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and existing_option.role_key = selected_option.role_key
  ) then
    raise exception 'Only one alternative may be selected for a programme role in a session';
  end if;
  return new;
end;
$$;

create trigger training_session_exercise_matches_slot
  before insert or update on public.training_session_exercises
  for each row execute function public.validate_training_session_exercise();

create or replace function public.validate_training_set_log()
returns trigger language plpgsql set search_path = public as $$
declare
  selected_logging_unit text;
begin
  select el.logging_unit into selected_logging_unit
  from public.training_session_exercises se
  join public.exercise_library el on el.id = se.exercise_id
  where se.id = new.training_session_exercise_id;

  if selected_logging_unit is null then
    raise exception 'Set log must belong to an existing session exercise';
  end if;

  if selected_logging_unit = 'external_load_kg'
    and (new.load_kg is null or new.assistance_kg is not null) then
    raise exception 'External-load exercises require load_kg only';
  end if;

  if selected_logging_unit = 'bodyweight'
    and (new.load_kg is not null or new.assistance_kg is not null) then
    raise exception 'Bodyweight exercises cannot have load_kg or assistance_kg';
  end if;

  if selected_logging_unit = 'assistance_kg'
    and (new.assistance_kg is null or new.load_kg is not null) then
    raise exception 'Assisted exercises require assistance_kg only';
  end if;

  return new;
end;
$$;

create trigger training_set_log_matches_logging_unit
  before insert or update on public.training_set_logs
  for each row execute function public.validate_training_set_log();

alter table public.exercise_library enable row level security;
alter table public.exercise_library_muscles enable row level security;
alter table public.training_programs enable row level security;
alter table public.training_program_slots enable row level security;
alter table public.training_slot_exercises enable row level security;
alter table public.training_sessions enable row level security;
alter table public.training_session_exercises enable row level security;
alter table public.training_set_logs enable row level security;

create policy "exercise library readable" on public.exercise_library for select to authenticated using (true);
create policy "exercise library muscles readable" on public.exercise_library_muscles for select to authenticated using (true);
create policy "training programs owned" on public.training_programs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "training slots owned" on public.training_program_slots for all to authenticated using (exists (select 1 from public.training_programs p where p.id = program_id and p.user_id = auth.uid())) with check (exists (select 1 from public.training_programs p where p.id = program_id and p.user_id = auth.uid()));
create policy "training slot exercises owned" on public.training_slot_exercises for all to authenticated using (exists (select 1 from public.training_program_slots s join public.training_programs p on p.id = s.program_id where s.id = training_slot_id and p.user_id = auth.uid())) with check (exists (select 1 from public.training_program_slots s join public.training_programs p on p.id = s.program_id where s.id = training_slot_id and p.user_id = auth.uid()));
create policy "training sessions owned" on public.training_sessions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and exists (select 1 from public.training_program_slots s join public.training_programs p on p.id = s.program_id where s.id = training_slot_id and p.user_id = auth.uid()));
create policy "training session exercises owned" on public.training_session_exercises for all to authenticated using (exists (select 1 from public.training_sessions s where s.id = training_session_id and s.user_id = auth.uid())) with check (exists (select 1 from public.training_sessions s where s.id = training_session_id and s.user_id = auth.uid()));
create policy "training set logs owned" on public.training_set_logs for all to authenticated using (exists (select 1 from public.training_session_exercises se join public.training_sessions s on s.id = se.training_session_id where se.id = training_session_exercise_id and s.user_id = auth.uid())) with check (exists (select 1 from public.training_session_exercises se join public.training_sessions s on s.id = se.training_session_id where se.id = training_session_exercise_id and s.user_id = auth.uid()));

insert into public.exercise_library (slug, display_name, equipment, movement_pattern, exercise_type, laterality, logging_unit, default_sets, default_rep_min, default_rep_max, default_rir, default_rest_seconds, progression_method)
values
  ('incline-barbell-bench-press', 'Incline Barbell Bench Press', array['barbell', 'bench'], 'incline_press', 'compound', 'bilateral', 'external_load_kg', 3, 6, 10, 2, 150, 'double_progression'),
  ('incline-dumbbell-press', 'Incline Dumbbell Press', array['dumbbells', 'bench'], 'incline_press', 'compound', 'bilateral', 'external_load_kg', 3, 8, 12, 2, 120, 'double_progression'),
  ('smith-machine-incline-press', 'Smith Machine Incline Press', array['smith machine', 'bench'], 'incline_press', 'compound', 'bilateral', 'external_load_kg', 3, 8, 12, 2, 120, 'double_progression'),
  ('flat-dumbbell-press', 'Flat Dumbbell Press', array['dumbbells', 'bench'], 'horizontal_press', 'compound', 'bilateral', 'external_load_kg', 3, 8, 12, 2, 120, 'double_progression'),
  ('weighted-dip', 'Weighted Dip', array['dip station', 'weight belt'], 'dip', 'compound', 'bilateral', 'external_load_kg', 3, 6, 10, 2, 150, 'double_progression'),
  ('bodyweight-pull-up', 'Bodyweight Pull-Up', array['pull-up bar'], 'vertical_pull', 'compound', 'bilateral', 'bodyweight', 3, 5, 8, 2, 150, 'bodyweight_reps'),
  ('assisted-pull-up', 'Assisted Pull-Up', array['assisted pull-up machine'], 'vertical_pull', 'compound', 'bilateral', 'assistance_kg', 3, 5, 8, 2, 150, 'assistance_reduction'),
  ('lat-pulldown', 'Lat Pulldown', array['cable machine'], 'vertical_pull', 'compound', 'bilateral', 'external_load_kg', 3, 8, 12, 2, 120, 'double_progression'),
  ('chest-supported-row', 'Chest-Supported Row', array['machine or bench', 'dumbbells'], 'horizontal_row', 'compound', 'bilateral', 'external_load_kg', 3, 8, 12, 2, 120, 'double_progression'),
  ('seated-cable-row', 'Seated Cable Row', array['cable machine'], 'horizontal_row', 'compound', 'bilateral', 'external_load_kg', 3, 8, 12, 2, 120, 'double_progression'),
  ('one-arm-dumbbell-row', 'One-Arm Dumbbell Row', array['dumbbell', 'bench'], 'horizontal_row', 'compound', 'unilateral', 'external_load_kg', 3, 8, 12, 2, 120, 'double_progression'),
  ('dumbbell-lateral-raise', 'Dumbbell Lateral Raise', array['dumbbells'], 'lateral_raise', 'isolation', 'bilateral', 'external_load_kg', 3, 12, 20, 1, 75, 'double_progression'),
  ('cable-lateral-raise', 'Cable Lateral Raise', array['cable machine'], 'lateral_raise', 'isolation', 'unilateral', 'external_load_kg', 3, 12, 20, 1, 75, 'double_progression'),
  ('machine-lateral-raise', 'Machine Lateral Raise', array['machine'], 'lateral_raise', 'isolation', 'bilateral', 'external_load_kg', 3, 12, 20, 1, 75, 'double_progression'),
  ('reverse-pec-deck', 'Reverse Pec Deck', array['machine'], 'rear_delt_fly', 'isolation', 'bilateral', 'external_load_kg', 3, 12, 20, 1, 75, 'double_progression'),
  ('cable-rear-delt-fly', 'Cable Rear-Delt Fly', array['cable machine'], 'rear_delt_fly', 'isolation', 'bilateral', 'external_load_kg', 3, 12, 20, 1, 75, 'double_progression'),
  ('dumbbell-shoulder-press', 'Dumbbell Shoulder Press', array['dumbbells', 'bench'], 'vertical_press', 'compound', 'bilateral', 'external_load_kg', 3, 6, 10, 2, 120, 'double_progression'),
  ('face-pull', 'Face Pull', array['cable machine'], 'scapular_retraction', 'isolation', 'bilateral', 'external_load_kg', 3, 12, 20, 1, 75, 'double_progression'),
  ('prone-y-raise', 'Prone Y Raise', array['bench', 'light dumbbells'], 'scapular_upward_rotation', 'isolation', 'bilateral', 'external_load_kg', 2, 12, 20, 1, 75, 'double_progression'),
  ('incline-dumbbell-curl', 'Incline Dumbbell Curl', array['dumbbells', 'bench'], 'elbow_flexion', 'isolation', 'bilateral', 'external_load_kg', 3, 8, 12, 1, 90, 'double_progression'),
  ('cable-curl', 'Cable Curl', array['cable machine'], 'elbow_flexion', 'isolation', 'bilateral', 'external_load_kg', 3, 8, 12, 1, 90, 'double_progression'),
  ('ez-bar-curl', 'EZ-Bar Curl', array['ez-bar'], 'elbow_flexion', 'isolation', 'bilateral', 'external_load_kg', 3, 6, 10, 1, 105, 'double_progression'),
  ('hammer-curl', 'Hammer Curl', array['dumbbells'], 'elbow_flexion', 'isolation', 'bilateral', 'external_load_kg', 2, 10, 15, 1, 90, 'double_progression'),
  ('reverse-curl', 'Reverse Curl', array['ez-bar or barbell'], 'elbow_flexion', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 90, 'double_progression'),
  ('overhead-cable-triceps-extension', 'Overhead Cable Triceps Extension', array['cable machine'], 'elbow_extension', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 90, 'double_progression'),
  ('overhead-dumbbell-triceps-extension', 'Overhead Dumbbell Triceps Extension', array['dumbbell'], 'elbow_extension', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 90, 'double_progression'),
  ('cable-triceps-pressdown', 'Cable Triceps Pressdown', array['cable machine'], 'elbow_extension', 'isolation', 'bilateral', 'external_load_kg', 3, 8, 12, 1, 90, 'double_progression'),
  ('reverse-wrist-curl', 'Reverse Wrist Curl', array['dumbbells or ez-bar'], 'wrist_extension', 'isolation', 'bilateral', 'external_load_kg', 2, 15, 20, 1, 75, 'double_progression'),
  ('wrist-curl', 'Wrist Curl', array['dumbbells or barbell'], 'wrist_flexion', 'isolation', 'bilateral', 'external_load_kg', 2, 12, 20, 1, 75, 'double_progression'),
  ('dumbbell-pronation-supination', 'Dumbbell Pronation / Supination', array['dumbbell'], 'forearm_rotation', 'isolation', 'unilateral', 'external_load_kg', 2, 12, 20, 1, 75, 'double_progression'),
  ('farmer-carry', 'Farmer Carry', array['dumbbells or trap bar'], 'loaded_carry', 'compound', 'bilateral', 'external_load_kg', 3, 20, 40, 2, 90, 'double_progression'),
  ('dumbbell-shrug', 'Dumbbell Shrug', array['dumbbells'], 'scapular_elevation', 'isolation', 'bilateral', 'external_load_kg', 3, 8, 15, 1, 90, 'double_progression'),
  ('back-squat', 'Back Squat', array['barbell', 'rack'], 'squat', 'compound', 'bilateral', 'external_load_kg', 3, 6, 10, 2, 150, 'double_progression'),
  ('hack-squat', 'Hack Squat', array['machine'], 'squat', 'compound', 'bilateral', 'external_load_kg', 3, 8, 12, 2, 150, 'double_progression'),
  ('romanian-deadlift', 'Romanian Deadlift', array['barbell or dumbbells'], 'hip_hinge', 'compound', 'bilateral', 'external_load_kg', 3, 6, 10, 2, 150, 'double_progression'),
  ('leg-extension', 'Leg Extension', array['machine'], 'knee_extension', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 90, 'double_progression'),
  ('lying-leg-curl', 'Lying Leg Curl', array['machine'], 'knee_flexion', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 90, 'double_progression'),
  ('seated-leg-curl', 'Seated Leg Curl', array['machine'], 'knee_flexion', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 90, 'double_progression'),
  ('bulgarian-split-squat', 'Bulgarian Split Squat', array['dumbbells', 'bench'], 'split_squat', 'compound', 'unilateral', 'external_load_kg', 3, 8, 12, 2, 120, 'double_progression'),
  ('barbell-hip-thrust', 'Barbell Hip Thrust', array['barbell', 'bench'], 'hip_extension', 'compound', 'bilateral', 'external_load_kg', 3, 8, 12, 2, 120, 'double_progression'),
  ('back-extension', 'Back Extension', array['back extension bench'], 'hip_extension', 'compound', 'bilateral', 'external_load_kg', 3, 10, 15, 2, 90, 'double_progression'),
  ('machine-hip-adduction', 'Machine Hip Adduction', array['machine'], 'hip_adduction', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 90, 'double_progression'),
  ('machine-hip-abduction', 'Machine Hip Abduction', array['machine'], 'hip_abduction', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 90, 'double_progression'),
  ('standing-calf-raise', 'Standing Calf Raise', array['machine'], 'plantarflexion', 'isolation', 'bilateral', 'external_load_kg', 4, 8, 15, 1, 90, 'double_progression'),
  ('seated-calf-raise', 'Seated Calf Raise', array['machine'], 'plantarflexion', 'isolation', 'bilateral', 'external_load_kg', 4, 10, 15, 1, 90, 'double_progression'),
  ('cable-crunch', 'Cable Crunch', array['cable machine'], 'trunk_flexion', 'isolation', 'bilateral', 'external_load_kg', 3, 10, 15, 1, 75, 'double_progression'),
  ('hanging-knee-raise', 'Hanging Knee Raise', array['pull-up bar'], 'hip_flexion', 'isolation', 'bilateral', 'bodyweight', 2, 10, 15, 1, 75, 'bodyweight_reps'),
  ('reverse-crunch', 'Reverse Crunch', array['mat'], 'trunk_flexion', 'isolation', 'bilateral', 'bodyweight', 3, 12, 20, 1, 75, 'bodyweight_reps'),
  ('side-plank', 'Side Plank', array['mat'], 'anti_lateral_flexion', 'isolation', 'unilateral', 'bodyweight', 2, 20, 45, 2, 60, 'bodyweight_reps')
on conflict (slug) do update set
  display_name = excluded.display_name, equipment = excluded.equipment, movement_pattern = excluded.movement_pattern,
  exercise_type = excluded.exercise_type, laterality = excluded.laterality, logging_unit = excluded.logging_unit,
  default_sets = excluded.default_sets, default_rep_min = excluded.default_rep_min, default_rep_max = excluded.default_rep_max,
  default_rir = excluded.default_rir, default_rest_seconds = excluded.default_rest_seconds, progression_method = excluded.progression_method;

update public.exercise_library
set description = case movement_pattern
  when 'incline_press' then 'An incline pressing variation with an upper-chest emphasis.'
  when 'horizontal_press' then 'A horizontal pressing variation with a middle-chest emphasis.'
  when 'dip' then 'A dip variation with lower-chest and triceps involvement.'
  when 'vertical_pull' then 'A vertical pulling variation focused on the lats and elbow flexors.'
  when 'horizontal_row' then 'A horizontal rowing variation focused on upper-back thickness.'
  when 'lateral_raise' then 'A lateral-delt isolation variation.'
  when 'rear_delt_fly' then 'A rear-delt isolation variation with upper-back support.'
  when 'vertical_press' then 'A vertical pressing variation focused on anterior delts.'
  when 'scapular_retraction' then 'A scapular retraction variation for rear delts and traps.'
  when 'scapular_upward_rotation' then 'A lower-trap focused scapular control variation.'
  when 'elbow_flexion' then 'An elbow-flexion variation for biceps and forearm development.'
  when 'elbow_extension' then 'An elbow-extension variation for triceps development.'
  when 'wrist_extension' then 'A wrist-extensor isolation variation.'
  when 'wrist_flexion' then 'A wrist-flexor isolation variation.'
  when 'forearm_rotation' then 'A forearm pronation and supination isolation variation.'
  when 'loaded_carry' then 'A loaded carry for grip and upper-back support.'
  when 'scapular_elevation' then 'A scapular elevation variation focused on upper traps.'
  when 'squat' then 'A knee-dominant lower-body compound variation.'
  when 'hip_hinge' then 'A hip-hinge compound variation for hamstrings and glutes.'
  when 'knee_extension' then 'A quadriceps isolation variation.'
  when 'knee_flexion' then 'A hamstring isolation variation.'
  when 'split_squat' then 'A unilateral lower-body compound variation.'
  when 'hip_extension' then 'A hip-extension variation for glutes and posterior chain.'
  when 'hip_adduction' then 'A hip-adductor isolation variation.'
  when 'hip_abduction' then 'A hip-abductor isolation variation.'
  when 'plantarflexion' then 'A calf-focused plantarflexion variation.'
  when 'trunk_flexion' then 'A trunk-flexion variation for the rectus abdominis.'
  when 'anti_lateral_flexion' then 'A trunk-stability variation with oblique involvement.'
  else 'A canonical exercise in the Vinesh Hypertrophy library.'
end
where description is null;

with mappings(exercise_slug, muscle_name, contribution, volume_credit) as (
  values
    ('incline-barbell-bench-press','upper_chest','primary',1.0), ('incline-barbell-bench-press','anterior_delts','secondary',0.5), ('incline-barbell-bench-press','triceps_lateral_head','secondary',0.25), ('incline-barbell-bench-press','triceps_medial_head','secondary',0.25),
    ('incline-dumbbell-press','upper_chest','primary',1.0), ('incline-dumbbell-press','anterior_delts','secondary',0.5), ('smith-machine-incline-press','upper_chest','primary',1.0),
    ('flat-dumbbell-press','mid_chest','primary',1.0), ('flat-dumbbell-press','anterior_delts','secondary',0.5), ('weighted-dip','lower_chest','primary',1.0), ('weighted-dip','triceps_lateral_head','secondary',0.25), ('weighted-dip','triceps_medial_head','secondary',0.25),
    ('bodyweight-pull-up','lats','primary',1.0), ('bodyweight-pull-up','biceps','secondary',0.5), ('assisted-pull-up','lats','primary',1.0), ('lat-pulldown','lats','primary',1.0), ('lat-pulldown','biceps','secondary',0.5),
    ('chest-supported-row','rhomboids','primary',1.0), ('chest-supported-row','mid_traps','secondary',0.5), ('seated-cable-row','rhomboids','primary',1.0), ('one-arm-dumbbell-row','lats','primary',1.0),
    ('dumbbell-lateral-raise','lateral_delts','primary',1.0), ('cable-lateral-raise','lateral_delts','primary',1.0), ('machine-lateral-raise','lateral_delts','primary',1.0),
    ('reverse-pec-deck','rear_delts','primary',1.0), ('cable-rear-delt-fly','rear_delts','primary',1.0),
    ('dumbbell-shoulder-press','anterior_delts','primary',1.0), ('dumbbell-shoulder-press','triceps_lateral_head','secondary',0.25), ('dumbbell-shoulder-press','triceps_medial_head','secondary',0.25), ('face-pull','rear_delts','primary',1.0), ('face-pull','mid_traps','secondary',0.5), ('face-pull','lower_traps','secondary',0.25), ('prone-y-raise','lower_traps','primary',1.0),
    ('incline-dumbbell-curl','biceps','primary',1.0), ('cable-curl','biceps','primary',1.0), ('ez-bar-curl','biceps','primary',1.0), ('hammer-curl','brachialis','primary',1.0), ('hammer-curl','brachioradialis','secondary',0.5), ('reverse-curl','brachioradialis','primary',1.0), ('reverse-curl','wrist_extensors','secondary',0.5),
    ('overhead-cable-triceps-extension','triceps_long_head','primary',1.0), ('overhead-dumbbell-triceps-extension','triceps_long_head','primary',1.0), ('cable-triceps-pressdown','triceps_lateral_head','primary',0.6), ('cable-triceps-pressdown','triceps_medial_head','primary',0.4),
    ('reverse-wrist-curl','wrist_extensors','primary',1.0), ('wrist-curl','wrist_flexors','primary',1.0),
    ('dumbbell-pronation-supination','pronation_supination','primary',1.0), ('farmer-carry','grip','primary',1.0), ('farmer-carry','upper_traps','secondary',0.25), ('dumbbell-shrug','upper_traps','primary',1.0),
    ('back-squat','quads','primary',1.0), ('back-squat','glutes','secondary',0.5), ('back-squat','trunk_stability','secondary',0.25), ('hack-squat','quads','primary',1.0),
    ('romanian-deadlift','hamstrings','primary',1.0), ('romanian-deadlift','glutes','secondary',0.5), ('romanian-deadlift','spinal_erectors','secondary',0.25),
    ('leg-extension','quads','primary',1.0), ('lying-leg-curl','hamstrings','primary',1.0), ('seated-leg-curl','hamstrings','primary',1.0), ('bulgarian-split-squat','quads','primary',1.0), ('bulgarian-split-squat','glutes','secondary',0.5), ('barbell-hip-thrust','glutes','primary',1.0), ('back-extension','spinal_erectors','primary',1.0), ('back-extension','glutes','secondary',0.5), ('machine-hip-adduction','adductors','primary',1.0), ('machine-hip-abduction','hip_abductors','primary',1.0),
    ('standing-calf-raise','gastrocnemius','primary',1.0), ('seated-calf-raise','soleus','primary',1.0), ('cable-crunch','abs','primary',1.0), ('hanging-knee-raise','abs','primary',1.0), ('reverse-crunch','abs','primary',1.0), ('side-plank','obliques','primary',1.0), ('side-plank','trunk_stability','secondary',0.5)
)
insert into public.exercise_library_muscles(exercise_id, muscle_name, contribution, volume_credit)
select e.id, m.muscle_name, m.contribution, m.volume_credit
from mappings m join public.exercise_library e on e.slug = m.exercise_slug
on conflict (exercise_id, muscle_name) do update set contribution = excluded.contribution, volume_credit = excluded.volume_credit;

create or replace function public.create_initial_mens_physique_program()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  pid uuid;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  select id into pid from public.training_programs where user_id = uid and name = 'Men''s Physique Four-Day Foundation';
  if pid is not null then return pid; end if;
  if exists (select 1 from public.training_programs where user_id = uid and is_active) then
    raise exception 'An active rebuilt training program already exists';
  end if;
  insert into public.training_programs(user_id, name, start_date) values (uid, 'Men''s Physique Four-Day Foundation', date '2026-10-12') returning id into pid;
  insert into public.training_program_slots(program_id, weekday, name, training_intent, order_index) values
    (pid, 1, 'Upper A', 'Upper chest, lats, lateral delts and arms', 1),
    (pid, 2, 'Lower A + Abs', 'Quads, hamstrings, calves and trunk flexion', 2),
    (pid, 4, 'Upper B', 'Upper chest, back thickness, delts and arms', 3),
    (pid, 6, 'Lower B + Arms + Forearms', 'Lower body, arms, forearms and abs', 4);
  with specs(slot_name, role_key, exercise_slug, is_default, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg) as (
    values
      ('Upper A','incline-press','incline-barbell-bench-press',true,1,3,6,10,2.0,150,2.5), ('Upper A','incline-press','incline-dumbbell-press',false,1,3,6,10,2.0,120,2.0), ('Upper A','incline-press','smith-machine-incline-press',false,1,3,6,10,2.0,120,2.5),
      ('Upper A','vertical-pull','bodyweight-pull-up',true,2,3,5,8,2.0,150,null), ('Upper A','vertical-pull','assisted-pull-up',false,2,3,5,8,2.0,150,null), ('Upper A','vertical-pull','lat-pulldown',false,2,3,8,12,2.0,120,2.5),
      ('Upper A','horizontal-row','chest-supported-row',true,3,3,8,12,2.0,120,2.5), ('Upper A','horizontal-row','seated-cable-row',false,3,3,8,12,2.0,120,2.5), ('Upper A','horizontal-row','one-arm-dumbbell-row',false,3,3,8,12,2.0,120,2.5),
      ('Upper A','lateral-raise','dumbbell-lateral-raise',true,4,3,12,20,1.0,75,1.0), ('Upper A','lateral-raise','cable-lateral-raise',false,4,3,12,20,1.0,75,1.0), ('Upper A','lateral-raise','machine-lateral-raise',false,4,3,12,20,1.0,75,2.5),
      ('Upper A','biceps-curl','incline-dumbbell-curl',true,5,3,8,12,1.0,90,2.0), ('Upper A','biceps-curl','cable-curl',false,5,3,8,12,1.0,90,2.5), ('Upper A','triceps-extension','overhead-cable-triceps-extension',true,6,3,10,15,1.0,90,2.5), ('Upper A','triceps-extension','overhead-dumbbell-triceps-extension',false,6,3,10,15,1.0,90,2.0), ('Upper A','wrist-extension','reverse-wrist-curl',true,7,2,15,20,1.0,75,1.0),
      ('Lower A + Abs','squat','back-squat',true,1,3,6,10,2.0,150,2.5), ('Lower A + Abs','squat','hack-squat',false,1,3,8,12,2.0,150,5.0), ('Lower A + Abs','hip-hinge','romanian-deadlift',true,2,3,6,10,2.0,150,2.5), ('Lower A + Abs','leg-extension','leg-extension',true,3,3,10,15,1.0,90,2.5), ('Lower A + Abs','leg-curl','seated-leg-curl',true,4,3,10,15,1.0,90,2.5), ('Lower A + Abs','leg-curl','lying-leg-curl',false,4,3,10,15,1.0,90,2.5), ('Lower A + Abs','calf-raise','standing-calf-raise',true,5,4,8,15,1.0,90,2.5), ('Lower A + Abs','calf-raise','seated-calf-raise',false,5,4,10,15,1.0,90,2.5), ('Lower A + Abs','cable-crunch','cable-crunch',true,6,3,10,15,1.0,75,2.5), ('Lower A + Abs','knee-raise','hanging-knee-raise',true,7,2,10,15,1.0,75,null),
      ('Upper B','incline-press','incline-dumbbell-press',true,1,3,8,12,2.0,120,2.0), ('Upper B','incline-press','incline-barbell-bench-press',false,1,3,8,12,2.0,150,2.5), ('Upper B','vertical-pull','lat-pulldown',true,2,3,8,12,2.0,120,2.5), ('Upper B','vertical-pull','bodyweight-pull-up',false,2,3,5,8,2.0,150,null), ('Upper B','vertical-pull','assisted-pull-up',false,2,3,5,8,2.0,150,null), ('Upper B','seated-row','seated-cable-row',true,3,3,8,12,2.0,120,2.5), ('Upper B','seated-row','chest-supported-row',false,3,3,8,12,2.0,120,2.5), ('Upper B','lateral-raise','cable-lateral-raise',true,4,3,12,20,1.0,75,1.0), ('Upper B','lateral-raise','dumbbell-lateral-raise',false,4,3,12,20,1.0,75,1.0), ('Upper B','lateral-raise','machine-lateral-raise',false,4,3,12,20,1.0,75,2.5), ('Upper B','rear-delt-fly','reverse-pec-deck',true,5,3,12,20,1.0,75,2.5), ('Upper B','rear-delt-fly','cable-rear-delt-fly',false,5,3,12,20,1.0,75,1.0), ('Upper B','incline-curl','incline-dumbbell-curl',true,6,3,8,12,1.0,90,2.0), ('Upper B','triceps-pressdown','cable-triceps-pressdown',true,7,3,8,12,1.0,90,2.5), ('Upper B','hammer-curl','hammer-curl',true,8,2,10,15,1.0,90,2.0),
      ('Lower B + Arms + Forearms','split-squat','bulgarian-split-squat',true,1,3,8,12,2.0,120,2.0), ('Lower B + Arms + Forearms','leg-curl','lying-leg-curl',true,2,3,10,15,1.0,90,2.5), ('Lower B + Arms + Forearms','leg-curl','seated-leg-curl',false,2,3,10,15,1.0,90,2.5), ('Lower B + Arms + Forearms','leg-extension','leg-extension',true,3,2,12,15,1.0,90,2.5), ('Lower B + Arms + Forearms','calf-raise','standing-calf-raise',true,4,4,10,15,1.0,90,2.5), ('Lower B + Arms + Forearms','calf-raise','seated-calf-raise',false,4,4,10,15,1.0,90,2.5), ('Lower B + Arms + Forearms','ez-curl','ez-bar-curl',true,5,3,6,10,1.0,105,2.5), ('Lower B + Arms + Forearms','triceps-extension','overhead-cable-triceps-extension',true,6,3,10,15,1.0,90,2.5), ('Lower B + Arms + Forearms','triceps-extension','overhead-dumbbell-triceps-extension',false,6,3,10,15,1.0,90,2.0), ('Lower B + Arms + Forearms','reverse-curl','reverse-curl',true,7,3,10,15,1.0,90,2.5), ('Lower B + Arms + Forearms','wrist-curl','wrist-curl',true,8,2,12,20,1.0,75,1.0), ('Lower B + Arms + Forearms','reverse-crunch','reverse-crunch',true,9,3,12,20,1.0,75,null)
  )
  insert into public.training_slot_exercises(training_slot_id, role_key, exercise_id, is_default, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg)
  select s.id, x.role_key, e.id, x.is_default, x.order_index, x.target_sets, x.rep_min, x.rep_max, x.rir_target, x.rest_seconds, x.progression_increment_kg
  from specs x join public.training_program_slots s on s.program_id = pid and s.name = x.slot_name join public.exercise_library e on e.slug = x.exercise_slug;
  return pid;
end;
$$;

-- The production project grants EXECUTE directly to anon by default. Revoking
-- PUBLIC alone would not remove that separate grant, so trigger internals are
-- explicitly private and the programme seed is explicitly authenticated-only.
revoke all on function public.validate_training_session_exercise() from public, anon, authenticated;
revoke all on function public.validate_training_set_log() from public, anon, authenticated;
revoke all on function public.create_initial_mens_physique_program() from public, anon;
grant execute on function public.create_initial_mens_physique_program() to authenticated;

-- Rebuilt workout operations. These functions are the only multi-write paths
-- the browser needs; all derive ownership from auth.uid().
create or replace function public.start_or_resume_training_session(
  p_training_slot_id uuid,
  p_scheduled_for date
)
returns table (
  id uuid,
  training_slot_id uuid,
  scheduled_for date,
  started_at timestamptz,
  completed_at timestamptz
)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.training_sessions%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_scheduled_for is null then raise exception 'Scheduled date is required'; end if;
  if not exists (
    select 1 from public.training_program_slots slot
    join public.training_programs program on program.id = slot.program_id
    where slot.id = p_training_slot_id and program.user_id = v_user_id
  ) then
    raise exception 'Training slot is not available to this user';
  end if;

  -- Serialize starts for one user/slot so retries and concurrent requests
  -- resume one unfinished session rather than creating duplicates.
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || p_training_slot_id::text, 0));
  select * into v_session
  from public.training_sessions session
  where session.user_id = v_user_id
    and session.training_slot_id = p_training_slot_id
    and session.completed_at is null
  order by session.started_at asc
  limit 1;

  if v_session.id is null then
    insert into public.training_sessions (user_id, training_slot_id, scheduled_for)
    values (v_user_id, p_training_slot_id, p_scheduled_for)
    on conflict on constraint training_sessions_user_id_training_slot_id_scheduled_for_key do update
      set updated_at = now()
    returning * into v_session;
  end if;

  insert into public.training_session_exercises (
    training_session_id, training_slot_exercise_id, exercise_id,
    exercise_name_snapshot, order_index, target_sets, rep_min, rep_max,
    rir_target, rest_seconds, progression_increment_kg
  )
  select
    v_session.id, option.id, option.exercise_id, exercise.display_name,
    option.order_index, option.target_sets, option.rep_min, option.rep_max,
    option.rir_target, option.rest_seconds, option.progression_increment_kg
  from public.training_slot_exercises option
  join public.exercise_library exercise on exercise.id = option.exercise_id
  where option.training_slot_id = p_training_slot_id and option.is_default
    and not exists (
      select 1
      from public.training_session_exercises existing
      join public.training_slot_exercises existing_option
        on existing_option.id = existing.training_slot_exercise_id
      where existing.training_session_id = v_session.id
        and existing_option.role_key = option.role_key
    )
  on conflict (training_session_id, training_slot_exercise_id) do nothing;

  return query select v_session.id, v_session.training_slot_id, v_session.scheduled_for,
    v_session.started_at, v_session.completed_at;
end;
$$;

create or replace function public.select_training_session_alternative(
  p_training_session_exercise_id uuid,
  p_training_slot_exercise_id uuid
)
returns table (
  id uuid,
  exercise_id uuid,
  exercise_name_snapshot text,
  training_slot_exercise_id uuid
)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not exists (
    select 1
    from public.training_session_exercises session_exercise
    join public.training_sessions session on session.id = session_exercise.training_session_id
    join public.training_slot_exercises current_option on current_option.id = session_exercise.training_slot_exercise_id
    join public.training_slot_exercises selected_option on selected_option.id = p_training_slot_exercise_id
    where session_exercise.id = p_training_session_exercise_id
      and session.user_id = v_user_id
      and session.completed_at is null
      and selected_option.training_slot_id = session.training_slot_id
      and selected_option.role_key = current_option.role_key
  ) then
    raise exception 'Exercise alternative is not available to this session';
  end if;
  if exists (
    select 1 from public.training_set_logs
    where training_session_exercise_id = p_training_session_exercise_id
  ) then
    raise exception 'Exercise selection cannot change after sets have been logged';
  end if;

  return query
  update public.training_session_exercises session_exercise
  set training_slot_exercise_id = selected_option.id,
      exercise_id = selected_option.exercise_id,
      exercise_name_snapshot = exercise.display_name,
      target_sets = selected_option.target_sets,
      rep_min = selected_option.rep_min,
      rep_max = selected_option.rep_max,
      rir_target = selected_option.rir_target,
      rest_seconds = selected_option.rest_seconds,
      progression_increment_kg = selected_option.progression_increment_kg
  from public.training_slot_exercises selected_option
  join public.exercise_library exercise on exercise.id = selected_option.exercise_id
  where session_exercise.id = p_training_session_exercise_id
    and selected_option.id = p_training_slot_exercise_id
  returning session_exercise.id, session_exercise.exercise_id,
    session_exercise.exercise_name_snapshot, session_exercise.training_slot_exercise_id;
end;
$$;

create or replace function public.save_training_set_log(
  p_training_session_exercise_id uuid,
  p_set_kind text,
  p_set_number smallint,
  p_load_kg numeric,
  p_assistance_kg numeric,
  p_reps smallint,
  p_rir_actual numeric,
  p_notes text default null
)
returns table (
  id uuid,
  training_session_exercise_id uuid,
  set_kind text,
  set_number smallint,
  load_kg numeric,
  assistance_kg numeric,
  reps smallint,
  rir_actual numeric,
  notes text
)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_set_kind not in ('warmup', 'working') then raise exception 'Set kind must be warmup or working'; end if;
  if not exists (
    select 1
    from public.training_session_exercises session_exercise
    join public.training_sessions session on session.id = session_exercise.training_session_id
    where session_exercise.id = p_training_session_exercise_id
      and session.user_id = v_user_id
      and session.completed_at is null
  ) then
    raise exception 'Session exercise is not available for logging';
  end if;

  return query
  insert into public.training_set_logs (
    training_session_exercise_id, set_kind, set_number, load_kg,
    assistance_kg, reps, rir_actual, notes
  ) values (
    p_training_session_exercise_id, p_set_kind, p_set_number, p_load_kg,
    p_assistance_kg, p_reps, p_rir_actual, p_notes
  )
  on conflict on constraint training_set_logs_one_set_per_kind do update
  set load_kg = excluded.load_kg,
      assistance_kg = excluded.assistance_kg,
      reps = excluded.reps,
      rir_actual = excluded.rir_actual,
      notes = excluded.notes
  returning training_set_logs.id, training_set_logs.training_session_exercise_id,
    training_set_logs.set_kind, training_set_logs.set_number,
    training_set_logs.load_kg, training_set_logs.assistance_kg,
    training_set_logs.reps, training_set_logs.rir_actual, training_set_logs.notes;
end;
$$;

create or replace function public.delete_training_set_log(p_training_set_log_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  delete from public.training_set_logs set_log
  using public.training_session_exercises session_exercise
  join public.training_sessions session on session.id = session_exercise.training_session_id
  where set_log.id = p_training_set_log_id
    and set_log.training_session_exercise_id = session_exercise.id
    and session.user_id = v_user_id
    and session.completed_at is null;
  if not found then raise exception 'Set log is not available for deletion'; end if;
end;
$$;

create or replace function public.complete_training_session(p_training_session_id uuid)
returns table (id uuid, completed_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  return query
  update public.training_sessions session
  set completed_at = coalesce(session.completed_at, now())
  where session.id = p_training_session_id and session.user_id = v_user_id
  returning session.id, session.completed_at;
  if not found then raise exception 'Session is not available for completion'; end if;
end;
$$;

create or replace function public.training_exercise_history(p_exercise_id uuid)
returns table (
  session_id uuid,
  completed_at timestamptz,
  scheduled_for date,
  sets jsonb
)
language sql security invoker set search_path = public as $$
  select session.id, session.completed_at, session.scheduled_for,
    jsonb_agg(jsonb_build_object(
      'set_number', set_log.set_number,
      'load_kg', set_log.load_kg,
      'assistance_kg', set_log.assistance_kg,
      'reps', set_log.reps,
      'rir_actual', set_log.rir_actual
    ) order by set_log.set_number) as sets
  from public.training_sessions session
  join public.training_session_exercises session_exercise
    on session_exercise.training_session_id = session.id
  join public.training_set_logs set_log
    on set_log.training_session_exercise_id = session_exercise.id
  where session.user_id = auth.uid()
    and session.completed_at is not null
    and session_exercise.exercise_id = p_exercise_id
    and set_log.set_kind = 'working'
  group by session.id, session.completed_at, session.scheduled_for
  order by session.completed_at desc;
$$;

create or replace function public.training_previous_performance(p_exercise_id uuid)
returns table (
  session_id uuid,
  completed_at timestamptz,
  scheduled_for date,
  sets jsonb
)
language sql security invoker set search_path = public as $$
  select * from public.training_exercise_history(p_exercise_id) limit 1;
$$;

create or replace function public.training_personal_records()
returns table (
  exercise_id uuid,
  exercise_name text,
  logging_unit text,
  heaviest_load_kg numeric,
  most_reps smallint,
  best_estimated_1rm numeric,
  lowest_assistance_kg numeric
)
language sql security invoker set search_path = public as $$
  select
    session_exercise.exercise_id,
    max(session_exercise.exercise_name_snapshot) as exercise_name,
    max(exercise.logging_unit) as logging_unit,
    max(set_log.load_kg) filter (where exercise.logging_unit = 'external_load_kg') as heaviest_load_kg,
    max(set_log.reps) as most_reps,
    max(set_log.load_kg * (1 + set_log.reps::numeric / 30))
      filter (where exercise.logging_unit = 'external_load_kg') as best_estimated_1rm,
    min(set_log.assistance_kg) filter (where exercise.logging_unit = 'assistance_kg') as lowest_assistance_kg
  from public.training_sessions session
  join public.training_session_exercises session_exercise
    on session_exercise.training_session_id = session.id
  join public.exercise_library exercise on exercise.id = session_exercise.exercise_id
  join public.training_set_logs set_log on set_log.training_session_exercise_id = session_exercise.id
  where session.user_id = auth.uid()
    and session.completed_at is not null
    and set_log.set_kind = 'working'
  group by session_exercise.exercise_id;
$$;

create or replace function public.training_muscle_volume(
  p_from date default null,
  p_to date default null
)
returns table (
  muscle_name text,
  contribution text,
  working_sets bigint,
  credited_sets numeric,
  external_load_volume numeric,
  completed_sessions bigint
)
language sql security invoker set search_path = public as $$
  select
    mapping.muscle_name,
    mapping.contribution,
    count(set_log.id)::bigint as working_sets,
    sum(mapping.volume_credit)::numeric(12,2) as credited_sets,
    coalesce(sum(set_log.load_kg * set_log.reps)
      filter (where exercise.logging_unit = 'external_load_kg'), 0)::numeric(12,2) as external_load_volume,
    count(distinct session.id)::bigint as completed_sessions
  from public.training_sessions session
  join public.training_session_exercises session_exercise
    on session_exercise.training_session_id = session.id
  join public.exercise_library exercise on exercise.id = session_exercise.exercise_id
  join public.exercise_library_muscles mapping on mapping.exercise_id = exercise.id
  join public.training_set_logs set_log on set_log.training_session_exercise_id = session_exercise.id
  where session.user_id = auth.uid()
    and session.completed_at is not null
    and set_log.set_kind = 'working'
    and (p_from is null or session.completed_at::date >= p_from)
    and (p_to is null or session.completed_at::date <= p_to)
  group by mapping.muscle_name, mapping.contribution
  order by mapping.muscle_name, mapping.contribution;
$$;

create or replace function public.training_completed_sessions(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (session_id uuid, training_slot_id uuid, completed_at timestamptz, scheduled_for date)
language sql security invoker set search_path = public as $$
  select session.id, session.training_slot_id, session.completed_at, session.scheduled_for
  from public.training_sessions session
  where session.user_id = auth.uid()
    and session.completed_at is not null
    and (p_from is null or session.completed_at >= p_from)
    and (p_to is null or session.completed_at < p_to)
  order by session.completed_at desc;
$$;

-- These are the only rebuilt browser RPCs. Remove both PUBLIC and the
-- project's explicit anon default grant before allowing authenticated callers.
revoke all on function public.start_or_resume_training_session(uuid, date) from public, anon;
revoke all on function public.select_training_session_alternative(uuid, uuid) from public, anon;
revoke all on function public.save_training_set_log(uuid, text, smallint, numeric, numeric, smallint, numeric, text) from public, anon;
revoke all on function public.delete_training_set_log(uuid) from public, anon;
revoke all on function public.complete_training_session(uuid) from public, anon;
revoke all on function public.training_exercise_history(uuid) from public, anon;
revoke all on function public.training_previous_performance(uuid) from public, anon;
revoke all on function public.training_personal_records() from public, anon;
revoke all on function public.training_muscle_volume(date, date) from public, anon;
revoke all on function public.training_completed_sessions(timestamptz, timestamptz) from public, anon;
grant execute on function public.start_or_resume_training_session(uuid, date) to authenticated;
grant execute on function public.select_training_session_alternative(uuid, uuid) to authenticated;
grant execute on function public.save_training_set_log(uuid, text, smallint, numeric, numeric, smallint, numeric, text) to authenticated;
grant execute on function public.delete_training_set_log(uuid) to authenticated;
grant execute on function public.complete_training_session(uuid) to authenticated;
grant execute on function public.training_exercise_history(uuid) to authenticated;
grant execute on function public.training_previous_performance(uuid) to authenticated;
grant execute on function public.training_personal_records() to authenticated;
grant execute on function public.training_muscle_volume(date, date) to authenticated;
grant execute on function public.training_completed_sessions(timestamptz, timestamptz) to authenticated;

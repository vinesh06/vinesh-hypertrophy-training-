-- VINESH HYPERTROPHY — Phase 1 schema, RLS, and program bootstrap.
create extension if not exists pgcrypto;
create type public.intensity_technique as enum ('LP', 'DS', 'RP');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.programs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  duration_weeks smallint not null check (duration_weeks between 1 and 104),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);
create table public.workout_days (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  name text not null check (char_length(trim(name)) between 1 and 100),
  order_index smallint not null check (order_index >= 0),
  created_at timestamptz not null default now(),
  unique (program_id, order_index)
);
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) between 1 and 120),
  category text not null check (char_length(trim(category)) between 1 and 60),
  notes text,
  created_at timestamptz not null default now()
);
create table public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  workout_day_id uuid not null references public.workout_days(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete restrict,
  order_index smallint not null check (order_index > 0),
  target_sets smallint not null check (target_sets between 1 and 20),
  rep_min smallint not null check (rep_min between 1 and 100),
  rep_max smallint not null check (rep_max between rep_min and 100),
  rir_target text,
  rest_seconds smallint not null check (rest_seconds between 15 and 1800),
  intensity_technique public.intensity_technique,
  intensity_note text,
  notes text,
  superset_group text,
  progression_increment numeric(6,2) not null default 2.5 check (progression_increment > 0 and progression_increment <= 100),
  default_working_weight numeric(7,2) check (default_working_weight >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workout_day_id, order_index)
);
create table public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workout_day_id uuid not null references public.workout_days(id) on delete restrict,
  week_number smallint not null check (week_number between 1 and 104),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  bodyweight numeric(6,2) check (bodyweight > 0 and bodyweight < 500),
  sleep_hours numeric(3,1) check (sleep_hours between 0 and 24),
  energy_rating smallint check (energy_rating between 1 and 5),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (completed_at is null or completed_at >= started_at)
);
create table public.set_logs (
  id uuid primary key default gen_random_uuid(),
  workout_session_id uuid not null references public.workout_sessions(id) on delete cascade,
  workout_exercise_id uuid not null references public.workout_exercises(id) on delete restrict,
  set_number smallint not null check (set_number between 1 and 30),
  weight numeric(7,2) not null check (weight >= 0 and weight < 2000),
  reps smallint not null check (reps between 0 and 200),
  rir_actual numeric(3,1) check (rir_actual between 0 and 10),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workout_session_id, workout_exercise_id, set_number)
);
create table public.bodyweight_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  weight numeric(6,2) not null check (weight > 0 and weight < 500),
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index programs_user_created_idx on public.programs (user_id, created_at desc);
create index workout_days_program_order_idx on public.workout_days (program_id, order_index);
create index workout_exercises_day_order_idx on public.workout_exercises (workout_day_id, order_index);
create index workout_sessions_user_started_idx on public.workout_sessions (user_id, started_at desc);
create index workout_sessions_day_started_idx on public.workout_sessions (workout_day_id, started_at desc);
create index set_logs_session_exercise_idx on public.set_logs (workout_session_id, workout_exercise_id, set_number);
create index bodyweight_logs_user_recorded_idx on public.bodyweight_logs (user_id, recorded_at desc);

create or replace function public.set_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger programs_updated_at before update on public.programs for each row execute function public.set_updated_at();
create trigger workout_exercises_updated_at before update on public.workout_exercises for each row execute function public.set_updated_at();
create trigger workout_sessions_updated_at before update on public.workout_sessions for each row execute function public.set_updated_at();
create trigger set_logs_updated_at before update on public.set_logs for each row execute function public.set_updated_at();

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.programs enable row level security;
alter table public.workout_days enable row level security;
alter table public.exercises enable row level security;
alter table public.workout_exercises enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.set_logs enable row level security;
alter table public.bodyweight_logs enable row level security;

create policy "profiles private" on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy "programs owned" on public.programs for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "days owned" on public.workout_days for all using (exists (select 1 from public.programs p where p.id = program_id and p.user_id = auth.uid())) with check (exists (select 1 from public.programs p where p.id = program_id and p.user_id = auth.uid()));
create policy "exercise catalog readable" on public.exercises for select to authenticated using (true);
create policy "workout exercises owned" on public.workout_exercises for all using (exists (select 1 from public.workout_days wd join public.programs p on p.id = wd.program_id where wd.id = workout_day_id and p.user_id = auth.uid())) with check (exists (select 1 from public.workout_days wd join public.programs p on p.id = wd.program_id where wd.id = workout_day_id and p.user_id = auth.uid()));
create policy "sessions owned" on public.workout_sessions for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "set logs owned" on public.set_logs for all using (exists (select 1 from public.workout_sessions ws where ws.id = workout_session_id and ws.user_id = auth.uid())) with check (exists (select 1 from public.workout_sessions ws where ws.id = workout_session_id and ws.user_id = auth.uid()));
create policy "bodyweight owned" on public.bodyweight_logs for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.validate_set_log_exercise() returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (
    select 1 from public.workout_sessions ws join public.workout_exercises we on we.workout_day_id = ws.workout_day_id
    where ws.id = new.workout_session_id and we.id = new.workout_exercise_id
  ) then raise exception 'Set log exercise must belong to the session workout day'; end if;
  return new;
end;
$$;
create trigger set_log_exercise_matches_session before insert or update on public.set_logs for each row execute function public.validate_set_log_exercise();

-- Installs the supplied program per authenticated user. It is idempotent and
-- deliberately uses auth.uid() inside the database, never a browser-provided user id.
create or replace function public.bootstrap_hypertrophy_program() returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); pid uuid; did uuid; eid uuid; day jsonb; item jsonb; position smallint;
  template jsonb := $plan$[
    {"dow":0,"name":"REST","items":[]},
    {"dow":1,"name":"UPPER A","items":[
      {"name":"Incline Bench Press","category":"Chest","sets":3,"min":6,"max":10,"rir":"3→1","rest":150,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Weighted Pull-Up","category":"Back","sets":3,"min":5,"max":8,"rir":"3→1","rest":150,"tech":null,"note":null,"inc":2.5,"base":10,"group":null},
      {"name":"Chest-Supported Row","category":"Back","sets":3,"min":8,"max":12,"rir":"3→1","rest":120,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Cable Row","category":"Back","sets":2,"min":10,"max":15,"rir":"2→1","rest":90,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Cable Lateral Raise","category":"Shoulders","sets":3,"min":12,"max":20,"rir":"2→0–1","rest":75,"tech":"LP","note":"Final set","inc":2.5,"base":null,"group":null},
      {"name":"Bayesian Cable Curl","category":"Biceps","sets":3,"min":8,"max":12,"rir":"2→0–1","rest":90,"tech":"LP","note":"Final set","inc":2.5,"base":null,"group":null},
      {"name":"Overhead Cable Triceps Extension","category":"Triceps","sets":3,"min":10,"max":15,"rir":"2→1","rest":90,"tech":null,"note":null,"inc":2.5,"base":null,"group":null}]},
    {"dow":2,"name":"LOWER A","items":[
      {"name":"Back Squat","category":"Quads","sets":3,"min":6,"max":10,"rir":"3→1","rest":150,"tech":null,"note":null,"inc":5,"base":null,"group":null},
      {"name":"Romanian Deadlift","category":"Hamstrings","sets":3,"min":6,"max":10,"rir":"3→1","rest":150,"tech":null,"note":null,"inc":5,"base":null,"group":null},
      {"name":"Leg Extension","category":"Quads","sets":3,"min":10,"max":15,"rir":"2→0–1","rest":90,"tech":"DS","note":"Final set","inc":2.5,"base":null,"group":null},
      {"name":"Seated/Lying Leg Curl","category":"Hamstrings","sets":3,"min":8,"max":15,"rir":"2→0–1","rest":90,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Bulgarian Split Squat","category":"Quads","sets":2,"min":8,"max":12,"rir":"2→1","rest":120,"tech":null,"note":"Per leg","inc":2.5,"base":null,"group":null},
      {"name":"Standing Calf Raise","category":"Calves","sets":3,"min":8,"max":12,"rir":"2→0–1","rest":90,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Seated Calf Raise","category":"Calves","sets":2,"min":12,"max":20,"rir":null,"rest":75,"tech":"RP","note":"Final set","inc":2.5,"base":null,"group":null}]},
    {"dow":3,"name":"REST","items":[]},
    {"dow":4,"name":"PUSH","items":[
      {"name":"Incline Bench Press","category":"Chest","sets":3,"min":6,"max":10,"rir":"3→1","rest":150,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Weighted Dips","category":"Chest","sets":3,"min":6,"max":10,"rir":"3→1","rest":150,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Low-to-High Cable Fly","category":"Chest","sets":2,"min":12,"max":15,"rir":"2→0–1","rest":75,"tech":"LP","note":"Final set","inc":2.5,"base":null,"group":null},
      {"name":"Machine/Seated Shoulder Press","category":"Shoulders","sets":2,"min":6,"max":10,"rir":"2→1","rest":120,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Cable Lateral Raise","category":"Shoulders","sets":3,"min":12,"max":20,"rir":"2→0–1","rest":75,"tech":"LP","note":"Final set","inc":2.5,"base":null,"group":null},
      {"name":"Cable Triceps Pressdown","category":"Triceps","sets":3,"min":8,"max":12,"rir":"2→0–1","rest":90,"tech":"DS","note":"Final set","inc":2.5,"base":null,"group":null},
      {"name":"Overhead Cable Extension","category":"Triceps","sets":2,"min":10,"max":15,"rir":"2→0–1","rest":90,"tech":null,"note":null,"inc":2.5,"base":null,"group":null}]},
    {"dow":5,"name":"PULL","items":[
      {"name":"Weighted Pull-Up","category":"Back","sets":3,"min":5,"max":8,"rir":"3→1","rest":150,"tech":null,"note":null,"inc":2.5,"base":10,"group":null},
      {"name":"Chest-Supported Row","category":"Back","sets":3,"min":6,"max":10,"rir":"3→1","rest":150,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"One-Arm Cable Row","category":"Back","sets":3,"min":8,"max":12,"rir":"2→0–1","rest":105,"tech":null,"note":"Per side","inc":2.5,"base":null,"group":null},
      {"name":"Reverse Pec Deck","category":"Shoulders","sets":3,"min":12,"max":20,"rir":"2→0–1","rest":75,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Lat Pulldown","category":"Back","sets":2,"min":8,"max":12,"rir":"2→1","rest":120,"tech":null,"note":null,"inc":2.5,"base":null,"group":null},
      {"name":"Incline Dumbbell Curl","category":"Biceps","sets":3,"min":8,"max":12,"rir":"2→0–1","rest":90,"tech":"LP","note":"Final set","inc":2.5,"base":null,"group":null},
      {"name":"Preacher Curl","category":"Biceps","sets":2,"min":10,"max":15,"rir":"1–2→0–1","rest":90,"tech":null,"note":null,"inc":2.5,"base":null,"group":null}]},
    {"dow":6,"name":"LOWER B + ARM SPECIALIZATION","items":[
      {"name":"Leg Press","category":"Quads","sets":3,"min":8,"max":12,"rir":"3→1","rest":150,"tech":null,"note":null,"inc":5,"base":null,"group":null},
      {"name":"Romanian Deadlift","category":"Hamstrings","sets":2,"min":8,"max":12,"rir":"2→1","rest":120,"tech":null,"note":null,"inc":5,"base":null,"group":null},
      {"name":"Leg Extension","category":"Quads","sets":2,"min":12,"max":15,"rir":"1–2→0–1","rest":90,"tech":"DS","note":"Final set","inc":2.5,"base":null,"group":null},
      {"name":"Seated/Lying Leg Curl","category":"Hamstrings","sets":3,"min":10,"max":15,"rir":"2→0–1","rest":90,"tech":"RP","note":"Final set","inc":2.5,"base":null,"group":null},
      {"name":"EZ-Bar Curl","category":"Biceps","sets":3,"min":6,"max":10,"rir":"2→0–1","rest":105,"tech":null,"note":"Superset A","inc":2.5,"base":null,"group":"A"},
      {"name":"Cable Pressdown","category":"Triceps","sets":3,"min":8,"max":12,"rir":"2→1","rest":105,"tech":null,"note":"Superset B","inc":2.5,"base":null,"group":"A"},
      {"name":"Bayesian Cable Curl","category":"Biceps","sets":2,"min":10,"max":15,"rir":null,"rest":90,"tech":"LP","note":"Final set","inc":2.5,"base":null,"group":"B"},
      {"name":"Overhead Cable Extension","category":"Triceps","sets":2,"min":10,"max":15,"rir":null,"rest":90,"tech":"LP","note":"Final set","inc":2.5,"base":null,"group":"B"},
      {"name":"Standing Calf Raise","category":"Calves","sets":4,"min":10,"max":15,"rir":null,"rest":90,"tech":"RP","note":"Final set","inc":2.5,"base":null,"group":null}]}
  ]$plan$::jsonb;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  insert into public.profiles (id) values (uid) on conflict (id) do nothing;
  select id into pid from public.programs where user_id = uid and name = '12 Week Hypertrophy Program';
  if pid is not null then return pid; end if;
  insert into public.programs (user_id, name, duration_weeks) values (uid, '12 Week Hypertrophy Program', 12) returning id into pid;
  for day in select value from jsonb_array_elements(template) loop
    insert into public.workout_days (program_id, day_of_week, name, order_index) values (pid, (day->>'dow')::smallint, day->>'name', (day->>'dow')::smallint) returning id into did;
    position := 0;
    for item in select value from jsonb_array_elements(day->'items') loop
      position := position + 1;
      insert into public.exercises (name, category) values (item->>'name', item->>'category') on conflict (name) do update set name = excluded.name returning id into eid;
      insert into public.workout_exercises (workout_day_id, exercise_id, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, intensity_technique, intensity_note, notes, superset_group, progression_increment, default_working_weight)
      values (did, eid, position, (item->>'sets')::smallint, (item->>'min')::smallint, (item->>'max')::smallint, item->>'rir', (item->>'rest')::smallint, (item->>'tech')::public.intensity_technique, item->>'note', item->>'note', item->>'group', (item->>'inc')::numeric, (item->>'base')::numeric);
    end loop;
  end loop;
  return pid;
end;
$$;
revoke all on function public.bootstrap_hypertrophy_program() from public;
grant execute on function public.bootstrap_hypertrophy_program() to authenticated;

-- Relational exercise-to-muscle mapping and user-scoped completed-workout analytics.
create table if not exists public.muscle_groups (
  name text primary key check (name in ('Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Traps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Abs')),
  created_at timestamptz not null default now()
);

create table if not exists public.exercise_muscles (
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  muscle_name text not null references public.muscle_groups(name) on delete restrict,
  contribution text not null check (contribution in ('primary', 'secondary')),
  created_at timestamptz not null default now(),
  primary key (exercise_id, muscle_name)
);

create unique index if not exists exercise_muscles_one_primary_idx
  on public.exercise_muscles (exercise_id)
  where contribution = 'primary';
create index if not exists exercise_muscles_muscle_idx
  on public.exercise_muscles (muscle_name, contribution);

alter table public.muscle_groups enable row level security;
alter table public.exercise_muscles enable row level security;

drop policy if exists "muscle groups readable" on public.muscle_groups;
create policy "muscle groups readable" on public.muscle_groups for select to authenticated using (true);
drop policy if exists "exercise muscles readable" on public.exercise_muscles;
create policy "exercise muscles readable" on public.exercise_muscles for select to authenticated using (true);

insert into public.muscle_groups (name)
values
  ('Chest'), ('Back'), ('Shoulders'), ('Biceps'), ('Triceps'), ('Traps'),
  ('Quads'), ('Hamstrings'), ('Glutes'), ('Calves'), ('Abs')
on conflict (name) do nothing;

with mappings(exercise_name, muscle_name, contribution) as (
  values
    ('Incline Bench Press', 'Chest', 'primary'),
    ('Incline Bench Press', 'Shoulders', 'secondary'),
    ('Incline Bench Press', 'Triceps', 'secondary'),
    ('Weighted Pull-Up', 'Back', 'primary'),
    ('Weighted Pull-Up', 'Biceps', 'secondary'),
    ('Chest-Supported Row', 'Back', 'primary'),
    ('Chest-Supported Row', 'Biceps', 'secondary'),
    ('Cable Row', 'Back', 'primary'),
    ('Cable Row', 'Biceps', 'secondary'),
    ('One-Arm Cable Row', 'Back', 'primary'),
    ('One-Arm Cable Row', 'Biceps', 'secondary'),
    ('Lat Pulldown', 'Back', 'primary'),
    ('Lat Pulldown', 'Biceps', 'secondary'),
    ('Reverse Pec Deck', 'Shoulders', 'primary'),
    ('Reverse Pec Deck', 'Back', 'secondary'),
    ('Cable Lateral Raise', 'Shoulders', 'primary'),
    ('Machine/Seated Shoulder Press', 'Shoulders', 'primary'),
    ('Machine/Seated Shoulder Press', 'Triceps', 'secondary'),
    ('Weighted Dips', 'Chest', 'primary'),
    ('Weighted Dips', 'Triceps', 'secondary'),
    ('Low-to-High Cable Fly', 'Chest', 'primary'),
    ('Bayesian Cable Curl', 'Biceps', 'primary'),
    ('Incline Dumbbell Curl', 'Biceps', 'primary'),
    ('Preacher Curl', 'Biceps', 'primary'),
    ('EZ-Bar Curl', 'Biceps', 'primary'),
    ('Cable Pressdown', 'Triceps', 'primary'),
    ('Overhead Cable Triceps Extension', 'Triceps', 'primary'),
    ('Overhead Cable Extension', 'Triceps', 'primary'),
    ('Leg Press', 'Quads', 'primary'),
    ('Leg Press', 'Glutes', 'secondary'),
    ('Back Squat', 'Quads', 'primary'),
    ('Back Squat', 'Glutes', 'secondary'),
    ('Bulgarian Split Squat', 'Quads', 'primary'),
    ('Bulgarian Split Squat', 'Glutes', 'secondary'),
    ('Leg Extension', 'Quads', 'primary'),
    ('Romanian Deadlift', 'Hamstrings', 'primary'),
    ('Romanian Deadlift', 'Glutes', 'secondary'),
    ('Seated/Lying Leg Curl', 'Hamstrings', 'primary'),
    ('Standing Calf Raise', 'Calves', 'primary'),
    ('Seated Calf Raise', 'Calves', 'primary'),
    ('Cable Crunch', 'Abs', 'primary'),
    ('Hanging Knee Raise', 'Abs', 'primary'),
    ('Dumbbell Shrug', 'Traps', 'primary')
)
insert into public.exercise_muscles (exercise_id, muscle_name, contribution)
select e.id, m.muscle_name, m.contribution
from mappings m
join public.exercises e on e.name = m.exercise_name
on conflict (exercise_id, muscle_name) do update
set contribution = excluded.contribution;

create or replace function public.analytics_muscle_weekly()
returns table (
  muscle_name text,
  week_start date,
  direct_sets bigint,
  logged_volume numeric,
  sessions bigint,
  contributing_exercises bigint
)
language sql
security invoker
set search_path = public
as $$
  select
    em.muscle_name,
    date_trunc('week', ws.completed_at)::date as week_start,
    count(sl.id)::bigint as direct_sets,
    coalesce(sum(sl.weight * sl.reps), 0)::numeric(12,2) as logged_volume,
    count(distinct ws.id)::bigint as sessions,
    count(distinct we.exercise_id)::bigint as contributing_exercises
  from public.workout_sessions ws
  join public.set_logs sl on sl.workout_session_id = ws.id
  join public.workout_exercises we on we.id = sl.workout_exercise_id
  join public.exercise_muscles em on em.exercise_id = we.exercise_id and em.contribution = 'primary'
  where ws.user_id = auth.uid()
    and ws.completed_at is not null
  group by em.muscle_name, date_trunc('week', ws.completed_at)::date
  order by week_start, muscle_name;
$$;

create or replace function public.analytics_muscle_exercise_sessions()
returns table (
  muscle_name text,
  exercise_id uuid,
  exercise_name text,
  session_id uuid,
  performed_at timestamptz,
  direct_sets bigint,
  logged_volume numeric,
  top_weight numeric,
  top_reps smallint,
  estimated_1rm numeric
)
language sql
security invoker
set search_path = public
as $$
  select
    em.muscle_name,
    e.id as exercise_id,
    e.name as exercise_name,
    ws.id as session_id,
    ws.completed_at as performed_at,
    count(sl.id)::bigint as direct_sets,
    coalesce(sum(sl.weight * sl.reps), 0)::numeric(12,2) as logged_volume,
    max(sl.weight)::numeric(7,2) as top_weight,
    max(sl.reps)::smallint as top_reps,
    max(sl.weight * (1 + sl.reps::numeric / 30))::numeric(8,2) as estimated_1rm
  from public.workout_sessions ws
  join public.set_logs sl on sl.workout_session_id = ws.id
  join public.workout_exercises we on we.id = sl.workout_exercise_id
  join public.exercises e on e.id = we.exercise_id
  join public.exercise_muscles em on em.exercise_id = e.id and em.contribution = 'primary'
  where ws.user_id = auth.uid()
    and ws.completed_at is not null
  group by em.muscle_name, e.id, e.name, ws.id, ws.completed_at
  order by ws.completed_at desc;
$$;

revoke all on function public.analytics_muscle_weekly() from public;
revoke all on function public.analytics_muscle_exercise_sessions() from public;
grant execute on function public.analytics_muscle_weekly() to authenticated;
grant execute on function public.analytics_muscle_exercise_sessions() to authenticated;

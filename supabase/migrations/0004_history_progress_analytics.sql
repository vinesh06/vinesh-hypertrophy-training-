-- Phase 4: indexes and authenticated read helpers for history/progress screens.
create index workout_sessions_user_completed_at_idx
  on public.workout_sessions (user_id, completed_at desc)
  where completed_at is not null;
create index set_logs_workout_exercise_created_idx
  on public.set_logs (workout_exercise_id, created_at desc);

create or replace function public.analytics_strength(p_exercise_name text)
returns table (performed_at timestamptz, estimated_1rm numeric, top_weight numeric, top_reps smallint)
language sql
security invoker
set search_path = public
as $$
  select
    ws.completed_at as performed_at,
    max(sl.weight * (1 + sl.reps::numeric / 30))::numeric(8,2) as estimated_1rm,
    max(sl.weight)::numeric(7,2) as top_weight,
    max(sl.reps)::smallint as top_reps
  from public.workout_sessions ws
  join public.set_logs sl on sl.workout_session_id = ws.id
  join public.workout_exercises we on we.id = sl.workout_exercise_id
  join public.exercises e on e.id = we.exercise_id
  where ws.user_id = auth.uid()
    and ws.completed_at is not null
    and e.name = p_exercise_name
  group by ws.id, ws.completed_at
  order by ws.completed_at;
$$;

create or replace function public.analytics_weekly_volume()
returns table (week_number smallint, week_start date, total_volume numeric)
language sql
security invoker
set search_path = public
as $$
  select
    ws.week_number,
    date_trunc('week', ws.completed_at)::date as week_start,
    sum(sl.weight * sl.reps)::numeric(12,2) as total_volume
  from public.workout_sessions ws
  join public.set_logs sl on sl.workout_session_id = ws.id
  where ws.user_id = auth.uid() and ws.completed_at is not null
  group by ws.week_number, date_trunc('week', ws.completed_at)::date
  order by week_start;
$$;

create or replace function public.analytics_personal_records()
returns table (exercise_name text, max_weight numeric, max_reps smallint, estimated_1rm numeric)
language sql
security invoker
set search_path = public
as $$
  select
    e.name,
    max(sl.weight)::numeric(7,2) as max_weight,
    max(sl.reps)::smallint as max_reps,
    max(sl.weight * (1 + sl.reps::numeric / 30))::numeric(8,2) as estimated_1rm
  from public.workout_sessions ws
  join public.set_logs sl on sl.workout_session_id = ws.id
  join public.workout_exercises we on we.id = sl.workout_exercise_id
  join public.exercises e on e.id = we.exercise_id
  where ws.user_id = auth.uid() and ws.completed_at is not null
  group by e.name
  order by estimated_1rm desc nulls last;
$$;

create or replace function public.analytics_exercise_history(p_exercise_id uuid)
returns table (session_id uuid, performed_at timestamptz, workout_name text, sets jsonb)
language sql
security invoker
set search_path = public
as $$
  select
    ws.id,
    ws.completed_at,
    wd.name,
    jsonb_agg(
      jsonb_build_object('weight', sl.weight, 'reps', sl.reps, 'rir_actual', sl.rir_actual, 'set_number', sl.set_number)
      order by sl.set_number
    )
  from public.workout_sessions ws
  join public.workout_days wd on wd.id = ws.workout_day_id
  join public.set_logs sl on sl.workout_session_id = ws.id
  join public.workout_exercises we on we.id = sl.workout_exercise_id
  where ws.user_id = auth.uid()
    and ws.completed_at is not null
    and we.exercise_id = p_exercise_id
  group by ws.id, ws.completed_at, wd.name
  order by ws.completed_at desc;
$$;

revoke all on function public.analytics_strength(text) from public;
revoke all on function public.analytics_weekly_volume() from public;
revoke all on function public.analytics_personal_records() from public;
revoke all on function public.analytics_exercise_history(uuid) from public;
grant execute on function public.analytics_strength(text) to authenticated;
grant execute on function public.analytics_weekly_volume() to authenticated;
grant execute on function public.analytics_personal_records() to authenticated;
grant execute on function public.analytics_exercise_history(uuid) to authenticated;

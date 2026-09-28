-- Phase 3: atomic workout resumption and efficient, authenticated history reads.
create unique index workout_sessions_one_active_per_week_idx
  on public.workout_sessions (user_id, workout_day_id, week_number)
  where completed_at is null;

create or replace function public.start_or_resume_workout(
  p_workout_day_id uuid,
  p_week_number smallint
)
returns table (id uuid, started_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_week_number not between 1 and 104 then raise exception 'Invalid week number'; end if;
  if not exists (
    select 1
    from public.workout_days wd
    join public.programs p on p.id = wd.program_id
    where wd.id = p_workout_day_id and p.user_id = v_user_id
  ) then raise exception 'Workout day is not available to this user'; end if;

  return query
  insert into public.workout_sessions (user_id, workout_day_id, week_number)
  values (v_user_id, p_workout_day_id, p_week_number)
  on conflict (user_id, workout_day_id, week_number) where completed_at is null
  do update set updated_at = now()
  returning workout_sessions.id, workout_sessions.started_at;
end;
$$;

create or replace function public.previous_workout_performance(p_workout_day_id uuid)
returns table (workout_exercise_id uuid, sets jsonb)
language sql
security definer
set search_path = public
as $$
  with permitted_day as (
    select wd.id
    from public.workout_days wd
    join public.programs p on p.id = wd.program_id
    where wd.id = p_workout_day_id and p.user_id = auth.uid()
  ),
  latest_sessions as (
    select distinct on (sl.workout_exercise_id)
      sl.workout_exercise_id, ws.id as session_id
    from public.workout_sessions ws
    join public.set_logs sl on sl.workout_session_id = ws.id
    join permitted_day pd on pd.id = ws.workout_day_id
    where ws.user_id = auth.uid() and ws.completed_at is not null
    order by sl.workout_exercise_id, ws.completed_at desc
  )
  select ls.workout_exercise_id,
    jsonb_agg(
      jsonb_build_object('set_number', sl.set_number, 'weight', sl.weight, 'reps', sl.reps, 'rir_actual', sl.rir_actual)
      order by sl.set_number
    ) as sets
  from latest_sessions ls
  join public.set_logs sl on sl.workout_session_id = ls.session_id and sl.workout_exercise_id = ls.workout_exercise_id
  group by ls.workout_exercise_id;
$$;

revoke all on function public.start_or_resume_workout(uuid, smallint) from public;
revoke all on function public.previous_workout_performance(uuid) from public;
grant execute on function public.start_or_resume_workout(uuid, smallint) to authenticated;
grant execute on function public.previous_workout_performance(uuid) to authenticated;

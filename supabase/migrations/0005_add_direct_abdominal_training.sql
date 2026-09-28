-- Add nine weekly direct abdominal sets without duplicating existing user programmes.
-- Existing programme rows are updated below; new programmes are kept in sync by
-- wrapping the prior idempotent bootstrap function.

insert into public.exercises (name, category)
values
  ('Cable Crunch', 'Abs'),
  ('Hanging Knee Raise', 'Abs')
on conflict (name) do update set category = excluded.category;

with additions(day_of_week, exercise_name, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment) as (
  values
    (1::smallint, 'Cable Crunch'::text, 8::smallint, 3::smallint, 10::smallint, 15::smallint, '2→0–1'::text, 75::smallint, 2.5::numeric),
    (4::smallint, 'Hanging Knee Raise'::text, 8::smallint, 3::smallint, 8::smallint, 15::smallint, '2→0–1'::text, 75::smallint, 2.5::numeric),
    (6::smallint, 'Cable Crunch'::text, 10::smallint, 3::smallint, 10::smallint, 15::smallint, '2→0–1'::text, 75::smallint, 2.5::numeric)
)
insert into public.workout_exercises (
  workout_day_id, exercise_id, order_index, target_sets, rep_min, rep_max,
  rir_target, rest_seconds, progression_increment
)
select wd.id, e.id, a.order_index, a.target_sets, a.rep_min, a.rep_max,
  a.rir_target, a.rest_seconds, a.progression_increment
from public.programs p
join public.workout_days wd on wd.program_id = p.id
join additions a on a.day_of_week = wd.day_of_week
join public.exercises e on e.name = a.exercise_name
where p.name = '12 Week Hypertrophy Program'
  and not exists (
    select 1 from public.workout_exercises we
    where we.workout_day_id = wd.id and we.exercise_id = e.id
  );

-- Keep the original installer as the base programme creator, then add abs for
-- both existing and future authenticated users through the same ownership-bound
-- RPC. The rename avoids duplicating the original programme template.
alter function public.bootstrap_hypertrophy_program() rename to bootstrap_hypertrophy_program_base;

create or replace function public.ensure_hypertrophy_abdominal_training(p_program_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not exists (
    select 1 from public.programs
    where id = p_program_id and user_id = v_user_id and name = '12 Week Hypertrophy Program'
  ) then raise exception 'Program is not available to this user'; end if;

  insert into public.workout_exercises (
    workout_day_id, exercise_id, order_index, target_sets, rep_min, rep_max,
    rir_target, rest_seconds, progression_increment
  )
  select wd.id, e.id, a.order_index, a.target_sets, a.rep_min, a.rep_max,
    a.rir_target, a.rest_seconds, a.progression_increment
  from public.workout_days wd
  join (
    values
      (1::smallint, 'Cable Crunch'::text, 8::smallint, 3::smallint, 10::smallint, 15::smallint, '2→0–1'::text, 75::smallint, 2.5::numeric),
      (4::smallint, 'Hanging Knee Raise'::text, 8::smallint, 3::smallint, 8::smallint, 15::smallint, '2→0–1'::text, 75::smallint, 2.5::numeric),
      (6::smallint, 'Cable Crunch'::text, 10::smallint, 3::smallint, 10::smallint, 15::smallint, '2→0–1'::text, 75::smallint, 2.5::numeric)
  ) as a(day_of_week, exercise_name, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment)
    on a.day_of_week = wd.day_of_week
  join public.exercises e on e.name = a.exercise_name
  where wd.program_id = p_program_id
    and not exists (
      select 1 from public.workout_exercises we
      where we.workout_day_id = wd.id and we.exercise_id = e.id
    );
end;
$$;

create or replace function public.bootstrap_hypertrophy_program()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_program_id uuid;
begin
  v_program_id := public.bootstrap_hypertrophy_program_base();
  perform public.ensure_hypertrophy_abdominal_training(v_program_id);
  return v_program_id;
end;
$$;

revoke all on function public.ensure_hypertrophy_abdominal_training(uuid) from public;
revoke all on function public.bootstrap_hypertrophy_program_base() from public;
revoke all on function public.bootstrap_hypertrophy_program_base() from authenticated;
revoke all on function public.bootstrap_hypertrophy_program() from public;
grant execute on function public.bootstrap_hypertrophy_program() to authenticated;

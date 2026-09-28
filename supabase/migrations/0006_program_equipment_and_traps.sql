-- Keep removed equipment out of active programmes without deleting historical set logs.
alter table public.workout_exercises
  add column if not exists is_active boolean not null default true;

create index if not exists workout_exercises_active_day_order_idx
  on public.workout_exercises (workout_day_id, order_index)
  where is_active;

insert into public.exercises (name, category)
values ('Dumbbell Shrug', 'Traps')
on conflict (name) do update set category = excluded.category;

-- Existing programmes retain historical Seated Calf Raise rows and logs, but no
-- longer surface it in active workouts or the programme view.
update public.workout_exercises we
set is_active = false
from public.workout_days wd, public.programs p, public.exercises e
where wd.program_id = p.id
  and e.id = we.exercise_id
  and we.workout_day_id = wd.id
  and p.name = '12 Week Hypertrophy Program'
  and e.name = 'Seated Calf Raise';

-- Make room for Dumbbell Shrug at Friday position six before adding it.
update public.workout_exercises we
set order_index = we.order_index + 100
from public.workout_days wd, public.programs p, public.exercises e
where wd.program_id = p.id
  and e.id = we.exercise_id
  and we.workout_day_id = wd.id
  and p.name = '12 Week Hypertrophy Program'
  and wd.day_of_week = 5
  and e.name in ('Incline Dumbbell Curl', 'Preacher Curl');

update public.workout_exercises we
set order_index = case e.name
  when 'Incline Dumbbell Curl' then 7
  when 'Preacher Curl' then 8
end
from public.workout_days wd, public.programs p, public.exercises e
where wd.program_id = p.id
  and e.id = we.exercise_id
  and we.workout_day_id = wd.id
  and p.name = '12 Week Hypertrophy Program'
  and wd.day_of_week = 5
  and e.name in ('Incline Dumbbell Curl', 'Preacher Curl');

insert into public.workout_exercises (
  workout_day_id, exercise_id, order_index, target_sets, rep_min, rep_max,
  rir_target, rest_seconds, progression_increment, is_active
)
select wd.id, e.id, 6, 3, 8, 15, '2→0–1', 105, 2.5, true
from public.programs p
join public.workout_days wd on wd.program_id = p.id and wd.day_of_week = 5
join public.exercises e on e.name = 'Dumbbell Shrug'
where p.name = '12 Week Hypertrophy Program'
  and not exists (
    select 1
    from public.workout_exercises we
    where we.workout_day_id = wd.id and we.exercise_id = e.id
  );

create or replace function public.ensure_hypertrophy_equipment_and_traps(p_program_id uuid)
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
    where id = p_program_id
      and user_id = v_user_id
      and name = '12 Week Hypertrophy Program'
  ) then
    raise exception 'Program is not available to this user';
  end if;

  update public.workout_exercises we
  set is_active = false
  from public.workout_days wd, public.exercises e
  where e.id = we.exercise_id
    and we.workout_day_id = wd.id
    and wd.program_id = p_program_id
    and e.name = 'Seated Calf Raise';

  update public.workout_exercises we
  set order_index = we.order_index + 100
  from public.workout_days wd, public.exercises e
  where e.id = we.exercise_id
    and we.workout_day_id = wd.id
    and wd.program_id = p_program_id
    and wd.day_of_week = 5
    and e.name in ('Incline Dumbbell Curl', 'Preacher Curl');

  update public.workout_exercises we
  set order_index = case e.name
    when 'Incline Dumbbell Curl' then 7
    when 'Preacher Curl' then 8
  end
  from public.workout_days wd, public.exercises e
  where e.id = we.exercise_id
    and we.workout_day_id = wd.id
    and wd.program_id = p_program_id
    and wd.day_of_week = 5
    and e.name in ('Incline Dumbbell Curl', 'Preacher Curl');

  insert into public.workout_exercises (
    workout_day_id, exercise_id, order_index, target_sets, rep_min, rep_max,
    rir_target, rest_seconds, progression_increment, is_active
  )
  select wd.id, e.id, 6, 3, 8, 15, '2→0–1', 105, 2.5, true
  from public.workout_days wd
  join public.exercises e on e.name = 'Dumbbell Shrug'
  where wd.program_id = p_program_id
    and wd.day_of_week = 5
    and not exists (
      select 1 from public.workout_exercises we
      where we.workout_day_id = wd.id and we.exercise_id = e.id
    );
end;
$$;

do $$
begin
  if to_regprocedure('public.bootstrap_hypertrophy_program_with_abs()') is null
    and to_regprocedure('public.bootstrap_hypertrophy_program()') is not null then
    execute 'alter function public.bootstrap_hypertrophy_program() rename to bootstrap_hypertrophy_program_with_abs';
  end if;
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
  v_program_id := public.bootstrap_hypertrophy_program_with_abs();
  perform public.ensure_hypertrophy_equipment_and_traps(v_program_id);
  return v_program_id;
end;
$$;

revoke all on function public.ensure_hypertrophy_equipment_and_traps(uuid) from public;
revoke all on function public.bootstrap_hypertrophy_program_with_abs() from public;
revoke all on function public.bootstrap_hypertrophy_program_with_abs() from authenticated;
revoke all on function public.bootstrap_hypertrophy_program() from public;
grant execute on function public.bootstrap_hypertrophy_program() to authenticated;

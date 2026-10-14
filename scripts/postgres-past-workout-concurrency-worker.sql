\set ON_ERROR_STOP on
\set QUIET 1

-- The coordinator creates this table only in the explicitly validated,
-- caller-provided disposable database. Announce readiness before becoming the
-- authenticated caller, then wait for the coordinator's explicit release.
insert into public.past_workout_validation_barrier (worker_id, state, recorded_at)
values (:'worker_id', 'ready', clock_timestamp());

do $$
declare v_deadline timestamptz := clock_timestamp() + interval '15 seconds';
begin
  loop
    if exists (
      select 1 from public.past_workout_validation_barrier
      where worker_id = 'coordinator' and state = 'release'
    ) then
      exit;
    end if;
    if clock_timestamp() >= v_deadline then
      raise exception 'Historical concurrency barrier timed out waiting for coordinator release';
    end if;
    perform pg_sleep(0.05);
  end loop;
end;
$$;

\o /dev/null
select set_config('application_name', 'past-workout-concurrency-worker-' || :'worker_id', false);
\o
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

with selected_option as (
  select slot.id as training_slot_id, option.id as training_slot_exercise_id
  from public.training_program_slots slot
  join public.training_programs program on program.id = slot.program_id
  join public.training_slot_exercises option on option.training_slot_id = slot.id
  join public.exercise_library exercise on exercise.id = option.exercise_id
  where program.user_id = auth.uid()
    and program.is_active
    and option.is_default
    and exercise.logging_unit = 'external_load_kg'
  order by slot.weekday, slot.order_index, option.order_index
  limit 1
)
select id
from selected_option,
  public.record_completed_training_session(
    selected_option.training_slot_id,
    ((now() at time zone 'Asia/Kuala_Lumpur')::date - 60),
    :'request_id'::uuid,
    jsonb_build_array(jsonb_build_object(
      'training_slot_exercise_id', selected_option.training_slot_exercise_id,
      'sets', jsonb_build_array(jsonb_build_object(
        'set_kind', 'working', 'set_number', 1, 'load_kg', 45,
        'assistance_kg', null, 'reps', 8, 'rir_actual', 2,
        'notes', 'Concurrent retry validation'
      ))
    ))
  );

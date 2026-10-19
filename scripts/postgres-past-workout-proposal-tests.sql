-- Executable integration assertions for proposal 0012 plus the applied 0014 forward delta.
-- Run only after migrations 0001-0010, proposals 0011/0012, and 0014 in the existing
-- disposable PostgreSQL harness. This file creates no persistent fixture data
-- outside the transaction used by that harness.
\set ON_ERROR_STOP on

do $$
begin
  if not has_function_privilege('authenticated', 'public.record_completed_training_session(uuid,date,uuid,jsonb)', 'execute')
    or has_function_privilege('anon', 'public.record_completed_training_session(uuid,date,uuid,jsonb)', 'execute')
    or has_function_privilege('service_role', 'public.record_completed_training_session(uuid,date,uuid,jsonb)', 'execute') then
    raise exception 'Historical workout RPC grants are incorrect';
  end if;
  if has_table_privilege('public', 'public.training_sessions', 'insert')
    or has_table_privilege('public', 'public.training_sessions', 'update')
    or has_table_privilege('public', 'public.training_sessions', 'delete')
    or has_table_privilege('anon', 'public.training_sessions', 'insert')
    or has_table_privilege('anon', 'public.training_sessions', 'update')
    or has_table_privilege('anon', 'public.training_sessions', 'delete')
    or has_table_privilege('authenticated', 'public.training_sessions', 'insert')
    or has_table_privilege('authenticated', 'public.training_sessions', 'update')
    or has_table_privilege('authenticated', 'public.training_sessions', 'delete') then
    raise exception 'Authenticated callers still have direct training session DML';
  end if;
end;
$$;

-- Capture a valid athlete-A slot/option as the local harness owner before
-- impersonating athlete B. Under RLS, athlete B must not be able to discover
-- these values by querying the programme tables directly.
do $$
declare
  v_slot uuid;
  v_option uuid;
  v_logging_unit text;
begin
  select slot.id, option.id, exercise.logging_unit
  into v_slot, v_option, v_logging_unit
  from public.training_program_slots slot
  join public.training_programs program on program.id = slot.program_id
  join public.training_slot_exercises option on option.training_slot_id = slot.id
  join public.exercise_library exercise on exercise.id = option.exercise_id
  where program.user_id = '11111111-1111-1111-1111-111111111111'
    and program.is_active
    and option.is_default
  order by slot.weekday, slot.order_index, option.order_index
  limit 1;
  if v_slot is null or v_option is null then
    raise exception 'Cross-user fixture requires an active default option';
  end if;
  perform set_config('test.cross_user_slot', v_slot::text, false);
  perform set_config('test.cross_user_option', v_option::text, false);
  perform set_config('test.cross_user_logging_unit', v_logging_unit, false);
end;
$$;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

-- Effective table privileges must reject a direct browser-style write; all
-- approved live/historical writes go through SECURITY DEFINER RPCs instead.
do $$
declare v_slot uuid;
begin
  select slot.id into v_slot
  from public.training_program_slots slot
  join public.training_programs program on program.id = slot.program_id
  where program.user_id = auth.uid() and program.is_active
  order by slot.weekday, slot.order_index limit 1;
  begin
    insert into public.training_sessions (user_id, training_slot_id, scheduled_for)
    values (auth.uid(), v_slot, (now() at time zone 'Asia/Kuala_Lumpur')::date);
    raise exception 'Direct training session DML was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

do $$
declare
  v_user_id uuid := auth.uid();
  v_slot uuid;
  v_other_slot uuid;
  v_option uuid;
  v_exercise_id uuid;
  v_historical_date date := ((now() at time zone 'Asia/Kuala_Lumpur')::date - 1);
  v_retry_id uuid := '33333333-3333-3333-3333-333333333333';
  v_session_id uuid;
  v_old_session_id uuid;
  v_history_first uuid;
  v_before_sessions integer;
  v_before_exercises integer;
  v_before_sets integer;
  v_legacy_sessions integer;
  v_legacy_sets integer;
  v_active_session uuid;
  v_payload jsonb;
begin
  select slot.id into v_slot
  from public.training_program_slots slot
  join public.training_programs program on program.id = slot.program_id
  where program.user_id = v_user_id and program.is_active and exists (
    select 1 from public.training_slot_exercises option
    join public.exercise_library exercise on exercise.id = option.exercise_id
    where option.training_slot_id = slot.id and option.is_default
      and exercise.logging_unit = 'external_load_kg'
  )
  order by slot.weekday, slot.order_index limit 1;
  select option.id, option.exercise_id into v_option, v_exercise_id
  from public.training_slot_exercises option
  join public.exercise_library exercise on exercise.id = option.exercise_id
  where option.training_slot_id = v_slot and option.is_default
    and exercise.logging_unit = 'external_load_kg'
  order by option.order_index limit 1;
  select slot.id into v_other_slot
  from public.training_program_slots slot
  join public.training_programs program on program.id = slot.program_id
  where program.user_id = v_user_id and program.is_active and slot.id <> v_slot and exists (
    select 1 from public.training_slot_exercises option
    join public.exercise_library exercise on exercise.id = option.exercise_id
    where option.training_slot_id = slot.id and option.is_default
      and exercise.logging_unit = 'external_load_kg'
  )
  order by slot.weekday, slot.order_index limit 1;
  if v_slot is null or v_option is null or v_other_slot is null then
    raise exception 'Historical-workout fixtures require at least two active programme slots';
  end if;

  v_payload := jsonb_build_array(jsonb_build_object(
    'training_slot_exercise_id', v_option,
    'sets', jsonb_build_array(jsonb_build_object(
      'set_kind', 'working', 'set_number', 1, 'load_kg', 50,
      'assistance_kg', null, 'reps', 10, 'rir_actual', 2, 'notes', 'Historical test set'
    ))
  ));
  select count(*) into v_legacy_sessions from public.workout_sessions;
  select count(*) into v_legacy_sets from public.set_logs;

  -- A complete payload creates the session, selected actual exercise and set atomically.
  select id into v_session_id
  from public.record_completed_training_session(v_slot, v_historical_date, v_retry_id, v_payload);
  if (select occurred_on from public.training_sessions where id = v_session_id) <> v_historical_date
    or (select completed_at is not null from public.training_sessions where id = v_session_id) is not true
    or (select count(*) from public.training_session_exercises where training_session_id = v_session_id) <> 1
    or (select count(*) from public.training_set_logs log join public.training_session_exercises exercise on exercise.id = log.training_session_exercise_id where exercise.training_session_id = v_session_id) <> 1 then
    raise exception 'Historical session did not atomically persist its complete payload';
  end if;
  if (select exercise_id from public.training_session_exercises where training_session_id = v_session_id) <> v_exercise_id
    or (select original_exercise_id from public.training_session_exercises where training_session_id = v_session_id) <> v_exercise_id then
    raise exception 'Historical session did not persist the selected actual exercise and immutable original snapshot';
  end if;
  if not exists (
    select 1
    from public.training_session_exercises session_exercise
    join public.training_slot_exercises option on option.id = session_exercise.training_slot_exercise_id
    where session_exercise.training_session_id = v_session_id
      and session_exercise.prescription_label is not distinct from option.prescription_label
      and session_exercise.execution_cue is not distinct from option.execution_cue
      and session_exercise.working_set_prescriptions is not distinct from option.working_set_prescriptions
      and session_exercise.original_prescription_label is not distinct from option.prescription_label
      and session_exercise.original_execution_cue is not distinct from option.execution_cue
      and session_exercise.original_working_set_prescriptions is not distinct from option.working_set_prescriptions
  ) then
    raise exception 'Legacy historical session did not preserve its nullable V2 fields';
  end if;

  -- An exact retry is stable and produces no duplicate records.
  if (select id from public.record_completed_training_session(v_slot, v_historical_date, v_retry_id, v_payload)) <> v_session_id
    or (select count(*) from public.training_sessions where user_id = v_user_id and historical_request_id = v_retry_id) <> 1 then
    raise exception 'Exact historical request retry was not idempotent';
  end if;

  -- A request UUID cannot be reused with a changed payload; nothing changes.
  select count(*) into v_before_sessions from public.training_sessions;
  select count(*) into v_before_exercises from public.training_session_exercises;
  select count(*) into v_before_sets from public.training_set_logs;
  begin
    perform public.record_completed_training_session(v_slot, v_historical_date, v_retry_id,
      jsonb_set(v_payload, '{0,sets,0,reps}', '9'::jsonb));
    raise exception 'Changed historical request payload was accepted';
  exception when others then
    if position('Request ID was already used for a different historical workout' in sqlerrm) = 0 then raise; end if;
  end;
  if (select count(*) from public.training_sessions) <> v_before_sessions
    or (select count(*) from public.training_session_exercises) <> v_before_exercises
    or (select count(*) from public.training_set_logs) <> v_before_sets then
    raise exception 'Rejected request UUID reuse changed persisted records';
  end if;

  -- A downstream invalid set must roll back the session and its exercise.
  begin
    perform public.record_completed_training_session(v_other_slot, v_historical_date - 1, gen_random_uuid(),
      jsonb_build_array(jsonb_build_object('training_slot_exercise_id', (
        select option.id from public.training_slot_exercises option
        join public.exercise_library exercise on exercise.id = option.exercise_id
        where option.training_slot_id = v_other_slot and option.is_default
          and exercise.logging_unit = 'external_load_kg'
        order by option.order_index limit 1
      ), 'sets', jsonb_build_array(jsonb_build_object(
        'set_kind', 'working', 'set_number', 1, 'load_kg', 50, 'assistance_kg', 10, 'reps', 10, 'rir_actual', 2
      )))));
    raise exception 'Invalid downstream set was accepted';
  exception when others then
    if sqlstate <> 'P0001' or sqlerrm <> 'External-load exercises require load_kg only' then raise; end if;
  end;
  if (select count(*) from public.training_sessions) <> v_before_sessions
    or (select count(*) from public.training_session_exercises) <> v_before_exercises
    or (select count(*) from public.training_set_logs) <> v_before_sets then
    raise exception 'Invalid set did not roll back all historical inserts';
  end if;

  -- Yesterday succeeds above. The fixed Malaysia calendar date crosses
  -- midnight independently of the database/server timezone, while today and
  -- every future date are rejected by the authoritative database clock.
  if (timestamptz '2026-01-01 16:30:00+00' at time zone 'Asia/Kuala_Lumpur')::date <> date '2026-01-02' then
    raise exception 'Malaysia timezone boundary calculation is incorrect';
  end if;
  begin
    perform public.record_completed_training_session(v_other_slot, (now() at time zone 'Asia/Kuala_Lumpur')::date, gen_random_uuid(), v_payload);
    raise exception 'Today historical date was accepted';
  exception when others then
    if position('must be dated before today' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.record_completed_training_session(v_other_slot, ((now() at time zone 'Asia/Kuala_Lumpur')::date + 1), gen_random_uuid(), v_payload);
    raise exception 'Future historical date was accepted';
  exception when others then
    if position('must be dated before today' in sqlerrm) = 0 then raise; end if;
  end;

  -- An unfinished live session is separate from a completed historical entry.
  select id into v_active_session from public.start_or_resume_training_session(v_other_slot, (now() at time zone 'Asia/Kuala_Lumpur')::date);
  perform public.record_completed_training_session(v_other_slot, v_historical_date - 3, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('training_slot_exercise_id', (
      select option.id from public.training_slot_exercises option
      join public.exercise_library exercise on exercise.id = option.exercise_id
      where option.training_slot_id = v_other_slot and option.is_default
        and exercise.logging_unit = 'external_load_kg'
      order by option.order_index limit 1
    ), 'sets', jsonb_build_array(jsonb_build_object(
      'set_kind', 'working', 'set_number', 1, 'load_kg', 40, 'assistance_kg', null, 'reps', 10, 'rir_actual', 2
    )))));
  if (select completed_at from public.training_sessions where id = v_active_session) is not null then
    raise exception 'Historical logging completed or overwrote an unfinished live session';
  end if;

  -- Duplicate slot/date records are rejected without overwriting the original.
  begin
    perform public.record_completed_training_session(v_slot, v_historical_date, gen_random_uuid(), v_payload);
    raise exception 'Duplicate historical slot/date was accepted';
  exception when others then
    if position('A workout already exists for this programme slot and date' in sqlerrm) = 0 then raise; end if;
  end;
  if (select id from public.training_sessions where user_id = v_user_id and training_slot_id = v_slot and scheduled_for = v_historical_date) <> v_session_id then
    raise exception 'Duplicate historical slot/date overwrote the original session';
  end if;

  -- History/analytics use occurrence date and legacy tables remain untouched.
  select id into v_old_session_id
  from public.record_completed_training_session(v_slot, v_historical_date - 10, gen_random_uuid(), v_payload);
  select session_id into v_history_first
  from public.training_exercise_history(v_exercise_id)
  where session_id in (v_session_id, v_old_session_id)
  limit 1;
  if not exists (select 1 from public.training_completed_sessions((v_historical_date - 1)::timestamptz, (v_historical_date + 1)::timestamptz) item where item.session_id = v_session_id)
    or v_history_first <> v_session_id
    or not exists (select 1 from public.training_muscle_volume(v_historical_date, v_historical_date)) then
    raise exception 'Historical occurrence date was not used by rebuilt chronology queries';
  end if;
  if (select count(*) from public.workout_sessions) <> v_legacy_sessions
    or (select count(*) from public.set_logs) <> v_legacy_sets then
    raise exception 'Historical logging wrote legacy workout tables';
  end if;
end;
$$;

-- A different authenticated user cannot select another athlete's slot/session.
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare
  v_other_users_slot uuid := current_setting('test.cross_user_slot')::uuid;
  v_other_users_option uuid := current_setting('test.cross_user_option')::uuid;
  v_other_users_logging_unit text := current_setting('test.cross_user_logging_unit');
  v_other_users_payload jsonb;
begin
  v_other_users_payload := jsonb_build_array(jsonb_build_object(
    'training_slot_exercise_id', v_other_users_option,
    'sets', jsonb_build_array(jsonb_build_object(
      'set_kind', 'working', 'set_number', 1,
      'load_kg', case when v_other_users_logging_unit = 'external_load_kg' then 40 else null end,
      'assistance_kg', case when v_other_users_logging_unit = 'assistance_kg' then 20 else null end,
      'reps', 8, 'rir_actual', 2
    ))
  ));
  begin
    perform public.record_completed_training_session(v_other_users_slot, (now() at time zone 'Asia/Kuala_Lumpur')::date - 1, gen_random_uuid(), v_other_users_payload);
    raise exception 'Cross-user historical session was accepted';
  exception when others then
    if position('Training slot is not available to this user' in sqlerrm) = 0 then raise; end if;
  end;
end;
$$;
reset role;

-- V2 historical entries must snapshot the exact server-owned prescription from
-- the selected option.  The caller supplies only an option and performed sets;
-- it cannot choose or alter prescription JSON.
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$
declare
  v_user_id uuid := auth.uid();
  v_program_id uuid;
  v_slot uuid;
  v_option uuid;
  v_session_id uuid;
  v_historical_date date := ((now() at time zone 'Asia/Kuala_Lumpur')::date - 40);
  v_payload jsonb;
begin
  update public.training_programs set is_active = false where user_id = v_user_id and is_active;
  select public.install_vinesh_hypertrophy_v2_program() into v_program_id;
  select slot.id, option.id into v_slot, v_option
  from public.training_program_slots slot
  join public.training_slot_exercises option on option.training_slot_id = slot.id and option.is_default
  join public.exercise_library exercise on exercise.id = option.exercise_id
  where slot.program_id = v_program_id and exercise.logging_unit = 'external_load_kg'
  order by slot.weekday, option.order_index limit 1;
  if v_slot is null or v_option is null then raise exception 'V2 fixture requires an external-load default option'; end if;
  v_payload := jsonb_build_array(jsonb_build_object(
    'training_slot_exercise_id', v_option,
    'sets', jsonb_build_array(jsonb_build_object(
      'set_kind', 'working', 'set_number', 1, 'load_kg', 50,
      'assistance_kg', null, 'reps', 10, 'rir_actual', 2, 'notes', 'V2 historical test set'
    ))
  ));
  select id into v_session_id
  from public.record_completed_training_session(v_slot, v_historical_date, '44444444-4444-4444-4444-444444444444', v_payload);
  if not exists (
    select 1
    from public.training_session_exercises session_exercise
    join public.training_slot_exercises option on option.id = session_exercise.training_slot_exercise_id
    where session_exercise.training_session_id = v_session_id
      and session_exercise.prescription_label is not distinct from option.prescription_label
      and session_exercise.execution_cue is not distinct from option.execution_cue
      and session_exercise.working_set_prescriptions is not distinct from option.working_set_prescriptions
      and session_exercise.original_prescription_label is not distinct from option.prescription_label
      and session_exercise.original_execution_cue is not distinct from option.execution_cue
      and session_exercise.original_working_set_prescriptions is not distinct from option.working_set_prescriptions
  ) then
    raise exception 'V2 historical session did not preserve its immutable prescription snapshot';
  end if;
end;
$$;
reset role;

-- The V2 trigger must reject a mismatched snapshot rather than silently accept
-- NULL or caller-selected prescription fields for a V2 programme option.
do $$
declare
  v_program_id uuid;
  v_session_id uuid;
  v_slot uuid;
  v_option public.training_slot_exercises%rowtype;
begin
  select id into v_program_id from public.training_programs
  where user_id = '11111111-1111-1111-1111-111111111111' and name = 'Vinesh Hypertrophy Training V2';
  select slot.id into v_slot from public.training_program_slots slot
  where slot.program_id = v_program_id order by slot.weekday limit 1;
  select option.* into v_option from public.training_slot_exercises option
  where option.training_slot_id = v_slot and option.is_default
  order by option.order_index limit 1;
  begin
    insert into public.training_sessions (user_id, training_slot_id, scheduled_for)
    values ('11111111-1111-1111-1111-111111111111', v_slot, (now() at time zone 'Asia/Kuala_Lumpur')::date + 10)
    returning id into v_session_id;
    insert into public.training_session_exercises (
      training_session_id, training_slot_exercise_id, exercise_id,
      exercise_name_snapshot, order_index, target_sets, rep_min, rep_max,
      rir_target, rest_seconds, progression_increment_kg, prescription_label,
      execution_cue, working_set_prescriptions
    ) values (
      v_session_id, v_option.id, v_option.exercise_id,
      (select display_name from public.exercise_library where id = v_option.exercise_id),
      v_option.order_index, v_option.target_sets, v_option.rep_min, v_option.rep_max,
      v_option.rir_target, v_option.rest_seconds, v_option.progression_increment_kg,
      null, null, null
    );
    raise exception 'Mismatched V2 original snapshot was accepted';
  exception when others then
    if position('Original prescription must match a programme option for this session' in sqlerrm) = 0 then raise; end if;
  end;
end;
$$;

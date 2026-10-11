\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'athlete-a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'athlete-b@example.test');

do $$
begin
  if not has_table_privilege('authenticated', 'public.training_sessions', 'select,insert,update,delete') then
    raise exception 'Authenticated role lacks table privileges needed for RLS validation';
  end if;
  if not has_function_privilege('authenticated', 'public.create_initial_mens_physique_program()', 'execute') then
    raise exception 'Authenticated role cannot execute the programme seed function';
  end if;
end;
$$;

-- Production defaults grant EXECUTE directly to anon. Assert that 0010 removes
-- it function-by-function, while retaining only the intended authenticated RPCs.
do $$
declare
  browser_rpc text;
  internal_function text;
begin
  foreach browser_rpc in array array[
    'public.create_initial_mens_physique_program()',
    'public.start_or_resume_training_session(uuid,date)',
    'public.select_training_session_alternative(uuid,uuid)',
    'public.save_training_set_log(uuid,text,smallint,numeric,numeric,smallint,numeric,text)',
    'public.delete_training_set_log(uuid)',
    'public.complete_training_session(uuid)',
    'public.training_exercise_history(uuid)',
    'public.training_previous_performance(uuid)',
    'public.training_personal_records()',
    'public.training_muscle_volume(date,date)',
    'public.training_completed_sessions(timestamp with time zone,timestamp with time zone)'
  ] loop
    if has_function_privilege('anon', browser_rpc, 'execute') then
      raise exception 'Anonymous execution remains enabled for %', browser_rpc;
    end if;
    if not has_function_privilege('authenticated', browser_rpc, 'execute') then
      raise exception 'Authenticated execution is missing for %', browser_rpc;
    end if;
  end loop;

  foreach internal_function in array array[
    'public.validate_training_session_exercise()',
    'public.validate_training_set_log()'
  ] loop
    if has_function_privilege('anon', internal_function, 'execute')
      or has_function_privilege('authenticated', internal_function, 'execute') then
      raise exception 'Trigger helper has unnecessary application EXECUTE privilege: %', internal_function;
    end if;
  end loop;
end;
$$;

set role anon;
do $$
begin
  begin
    perform public.training_personal_records();
    raise exception 'Anonymous caller executed a protected rebuilt RPC';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

do $$
declare
  first_program uuid;
  second_program uuid;
  upper_a uuid;
  lower_a uuid;
  first_option uuid;
  second_option uuid;
  first_exercise uuid;
  first_name text;
  lower_option uuid;
  lower_exercise uuid;
  lower_name text;
  first_session uuid;
  first_session_exercise uuid;
  vertical_option uuid;
  vertical_exercise uuid;
  vertical_name text;
  vertical_session_exercise uuid;
begin
  first_program := public.create_initial_mens_physique_program();
  second_program := public.create_initial_mens_physique_program();
  if first_program <> second_program then
    raise exception 'Programme seed function is not idempotent';
  end if;
  if (select count(*) from public.training_programs where user_id = auth.uid()) <> 1 then
    raise exception 'Programme seed created duplicate programmes';
  end if;
  if (select count(*) from public.training_programs where user_id = auth.uid() and is_active) <> 1 then
    raise exception 'Programme seed did not leave exactly one active programme';
  end if;
  if (select count(*) from public.training_program_slots where program_id = first_program) <> 4 then
    raise exception 'Programme seed did not create four training slots';
  end if;
  if (select array_agg(weekday order by weekday) from public.training_program_slots where program_id = first_program) <> array[1, 2, 4, 6]::smallint[] then
    raise exception 'Programme seed has an unexpected four-day weekday schedule';
  end if;

  select id into upper_a from public.training_program_slots where program_id = first_program and weekday = 1;
  select id into lower_a from public.training_program_slots where program_id = first_program and weekday = 2;
  perform set_config('test.athlete_a_slot', upper_a::text, false);
  select tse.id, tse.exercise_id, el.display_name
  into first_option, first_exercise, first_name
  from public.training_slot_exercises tse
  join public.exercise_library el on el.id = tse.exercise_id
  where tse.training_slot_id = upper_a and tse.role_key = 'incline-press' and tse.is_default;
  select tse.id into second_option
  from public.training_slot_exercises tse
  where tse.training_slot_id = upper_a and tse.role_key = 'incline-press' and not tse.is_default
  order by tse.order_index, tse.id
  limit 1;
  select tse.id, tse.exercise_id, el.display_name
  into lower_option, lower_exercise, lower_name
  from public.training_slot_exercises tse
  join public.exercise_library el on el.id = tse.exercise_id
  where tse.training_slot_id = lower_a
  order by tse.order_index, tse.id
  limit 1;

  insert into public.training_sessions (user_id, training_slot_id, scheduled_for)
  values (auth.uid(), upper_a, date '2026-10-12')
  returning id into first_session;
  perform set_config('test.athlete_a_session', first_session::text, false);

  insert into public.training_session_exercises (
    training_session_id, training_slot_exercise_id, exercise_id,
    exercise_name_snapshot, order_index, target_sets, rep_min, rep_max,
    rir_target, rest_seconds, progression_increment_kg
  )
  select first_session, tse.id, tse.exercise_id, el.display_name, tse.order_index,
    tse.target_sets, tse.rep_min, tse.rep_max, tse.rir_target, tse.rest_seconds,
    tse.progression_increment_kg
  from public.training_slot_exercises tse
  join public.exercise_library el on el.id = tse.exercise_id
  where tse.id = first_option
  returning id into first_session_exercise;
  perform set_config('test.athlete_a_session_exercise', first_session_exercise::text, false);

  insert into public.training_set_logs (
    training_session_exercise_id, set_kind, set_number, load_kg, reps, rir_actual
  ) values (first_session_exercise, 'working', 1, 60, 10, 2);

  begin
    insert into public.training_set_logs (
      training_session_exercise_id, set_kind, set_number, load_kg, assistance_kg, reps, rir_actual
    ) values (first_session_exercise, 'working', 2, 60, 20, 10, 2);
    raise exception 'External-load validation did not reject assistance';
  exception when others then
    if position('External-load exercises require load_kg only' in sqlerrm) = 0 then raise; end if;
  end;

  begin
    insert into public.training_session_exercises (
      training_session_id, training_slot_exercise_id, exercise_id,
      exercise_name_snapshot, order_index, target_sets, rep_min, rep_max,
      rir_target, rest_seconds, progression_increment_kg
    )
    select first_session, tse.id, tse.exercise_id, el.display_name, tse.order_index,
      tse.target_sets, tse.rep_min, tse.rep_max, tse.rir_target, tse.rest_seconds,
      tse.progression_increment_kg
    from public.training_slot_exercises tse
    join public.exercise_library el on el.id = tse.exercise_id
    where tse.id = second_option;
    raise exception 'Multiple alternatives for a programme role were accepted';
  exception when others then
    if position('Only one alternative may be selected' in sqlerrm) = 0 then raise; end if;
  end;

  begin
    update public.training_session_exercises
    set training_slot_exercise_id = second_option
    where id = first_session_exercise;
    raise exception 'Exercise selection changed after logging a set';
  exception when others then
    if position('Exercise selection cannot change after sets have been logged' in sqlerrm) = 0 then raise; end if;
  end;

  begin
    insert into public.training_session_exercises (
      training_session_id, training_slot_exercise_id, exercise_id,
      exercise_name_snapshot, order_index, target_sets, rep_min, rep_max,
      rir_target, rest_seconds, progression_increment_kg
    )
    select first_session, lower_option, lower_exercise, lower_name, 99,
      tse.target_sets, tse.rep_min, tse.rep_max, tse.rir_target, tse.rest_seconds,
      tse.progression_increment_kg
    from public.training_slot_exercises tse
    where tse.id = lower_option;
    raise exception 'Cross-slot alternative was accepted';
  exception when others then
    if position('Selected exercise does not belong to this training slot' in sqlerrm) = 0 then raise; end if;
  end;

  select tse.id, tse.exercise_id, el.display_name
  into vertical_option, vertical_exercise, vertical_name
  from public.training_slot_exercises tse
  join public.exercise_library el on el.id = tse.exercise_id
  where tse.training_slot_id = upper_a and tse.role_key = 'vertical-pull' and tse.is_default;
  insert into public.training_session_exercises (
    training_session_id, training_slot_exercise_id, exercise_id,
    exercise_name_snapshot, order_index, target_sets, rep_min, rep_max,
    rir_target, rest_seconds, progression_increment_kg
  )
  select first_session, tse.id, tse.exercise_id, el.display_name, tse.order_index,
    tse.target_sets, tse.rep_min, tse.rep_max, tse.rir_target, tse.rest_seconds,
    tse.progression_increment_kg
  from public.training_slot_exercises tse
  join public.exercise_library el on el.id = tse.exercise_id
  where tse.id = vertical_option
  returning id into vertical_session_exercise;
  insert into public.training_set_logs (training_session_exercise_id, set_kind, set_number, reps, rir_actual)
  values (vertical_session_exercise, 'working', 1, 8, 2);

  begin
    insert into public.training_set_logs (training_session_exercise_id, set_kind, set_number, load_kg, reps, rir_actual)
    values (vertical_session_exercise, 'working', 2, 5, 8, 2);
    raise exception 'Bodyweight validation accepted an external load';
  exception when others then
    if position('Bodyweight exercises cannot have load_kg or assistance_kg' in sqlerrm) = 0 then raise; end if;
  end;

  update public.training_sessions set completed_at = now() where id = first_session;
  if (select exercise_id from public.training_session_exercises where id = first_session_exercise) <> first_exercise then
    raise exception 'Actual exercise history did not retain the selected exercise';
  end if;

  insert into public.training_sessions (user_id, training_slot_id, scheduled_for)
  values (auth.uid(), upper_a, date '2026-10-19')
  returning id into first_session;
  select tse.id, tse.exercise_id, el.display_name
  into vertical_option, vertical_exercise, vertical_name
  from public.training_slot_exercises tse
  join public.exercise_library el on el.id = tse.exercise_id
  where tse.training_slot_id = upper_a
    and tse.role_key = 'vertical-pull'
    and el.logging_unit = 'assistance_kg';
  insert into public.training_session_exercises (
    training_session_id, training_slot_exercise_id, exercise_id,
    exercise_name_snapshot, order_index, target_sets, rep_min, rep_max,
    rir_target, rest_seconds, progression_increment_kg
  )
  select first_session, tse.id, tse.exercise_id, el.display_name, tse.order_index,
    tse.target_sets, tse.rep_min, tse.rep_max, tse.rir_target, tse.rest_seconds,
    tse.progression_increment_kg
  from public.training_slot_exercises tse
  join public.exercise_library el on el.id = tse.exercise_id
  where tse.id = vertical_option
  returning id into vertical_session_exercise;
  insert into public.training_set_logs (training_session_exercise_id, set_kind, set_number, assistance_kg, reps, rir_actual)
  values (vertical_session_exercise, 'working', 1, 35, 8, 2);
  begin
    insert into public.training_set_logs (training_session_exercise_id, set_kind, set_number, load_kg, reps, rir_actual)
    values (vertical_session_exercise, 'working', 2, 35, 8, 2);
    raise exception 'Assisted exercise validation accepted an external load';
  exception when others then
    if position('Assisted exercises require assistance_kg only' in sqlerrm) = 0 then raise; end if;
  end;
end;
$$;

reset role;

-- Exercise the rebuilt RPC layer as athlete A. This uses an existing slot but
-- creates no fake production data because this database is disposable.
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

do $$
declare
  v_slot uuid := current_setting('test.athlete_a_slot')::uuid;
  v_first record;
  v_second record;
  v_session_exercise uuid;
  v_default_option uuid;
  v_alternative uuid;
  v_actual_exercise uuid;
  v_saved record;
  v_history jsonb;
  v_records_load numeric;
  v_direct_sets bigint;
  v_secondary_sets bigint;
begin
  select * into v_first from public.start_or_resume_training_session(v_slot, date '2026-10-26');
  select * into v_second from public.start_or_resume_training_session(v_slot, date '2026-10-26');
  if v_first.id <> v_second.id then
    raise exception 'Repeated start requests did not resume the same session';
  end if;
  if (select count(*) from public.training_session_exercises where training_session_id = v_first.id) = 0 then
    raise exception 'Start did not snapshot default session exercises';
  end if;

  select session_exercise.id, session_exercise.training_slot_exercise_id
  into v_session_exercise, v_default_option
  from public.training_session_exercises session_exercise
  join public.training_slot_exercises option on option.id = session_exercise.training_slot_exercise_id
  where session_exercise.training_session_id = v_first.id
    and option.role_key = 'incline-press';
  select option.id into v_alternative
  from public.training_slot_exercises option
  join public.exercise_library exercise on exercise.id = option.exercise_id
  where option.training_slot_id = v_slot
    and option.role_key = 'incline-press'
    and option.id <> v_default_option
    and exercise.slug = 'incline-dumbbell-press';
  select exercise_id into v_actual_exercise
  from public.select_training_session_alternative(v_session_exercise, v_alternative);
  if v_actual_exercise <> (select exercise_id from public.training_slot_exercises where id = v_alternative) then
    raise exception 'Alternative selection did not persist the actual exercise';
  end if;

  perform public.save_training_set_log(
    v_session_exercise,
    'warmup'::text,
    1::smallint,
    100::numeric,
    null::numeric,
    5::smallint,
    null::numeric,
    null::text
  );
  select * into v_saved from public.save_training_set_log(
    v_session_exercise,
    'working'::text,
    1::smallint,
    50::numeric,
    null::numeric,
    10::smallint,
    2::numeric,
    null::text
  );
  select * into v_saved from public.save_training_set_log(
    v_session_exercise,
    'working'::text,
    1::smallint,
    50::numeric,
    null::numeric,
    11::smallint,
    2::numeric,
    'updated'::text
  );
  if (select count(*) from public.training_set_logs where training_session_exercise_id = v_session_exercise and set_kind = 'working' and set_number = 1) <> 1 then
    raise exception 'Set-log retry created a duplicate working set';
  end if;
  if (select reps from public.training_set_logs where id = v_saved.id) <> 11 then
    raise exception 'Set-log retry did not update the existing set';
  end if;

  perform public.complete_training_session(v_first.id);
  select sets into v_history from public.training_previous_performance(v_actual_exercise);
  if (v_history->0->>'reps')::smallint <> 11 then
    raise exception 'Previous performance did not use the actual selected exercise';
  end if;
  select heaviest_load_kg into v_records_load
  from public.training_personal_records()
  where exercise_id = v_actual_exercise;
  if v_records_load <> 50 then
    raise exception 'Warm-up set incorrectly affected personal records';
  end if;
  select working_sets into v_direct_sets
  from public.training_muscle_volume()
  where muscle_name = 'upper_chest' and contribution = 'primary';
  select working_sets into v_secondary_sets
  from public.training_muscle_volume()
  where muscle_name = 'anterior_delts' and contribution = 'secondary';
  -- The earlier completed fixture contributed one working incline set; the
  -- rebuilt session adds one. Its warm-up must not make either total three.
  if v_direct_sets <> 2 or v_secondary_sets <> 2 then
    raise exception 'Muscle volume did not use working-set-only direct and secondary attribution';
  end if;
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);

do $$
declare
  second_user_program uuid;
  first_user_session uuid := current_setting('test.athlete_a_session')::uuid;
  first_user_slot uuid := current_setting('test.athlete_a_slot')::uuid;
  first_user_session_exercise uuid := current_setting('test.athlete_a_session_exercise')::uuid;
begin
  second_user_program := public.create_initial_mens_physique_program();
  if (select count(*) from public.training_sessions where id = first_user_session) <> 0 then
    raise exception 'RLS exposed another athlete session';
  end if;
  begin
    insert into public.training_sessions (user_id, training_slot_id, scheduled_for)
    values (auth.uid(), first_user_slot, date '2026-10-13');
    raise exception 'Invalid cross-user session insert was accepted';
  exception
  when insufficient_privilege then
    null;
  end;
  begin
    insert into public.training_set_logs (training_session_exercise_id, set_kind, set_number, load_kg, reps, rir_actual)
    values (first_user_session_exercise, 'working', 2, 60, 10, 2);
    raise exception 'Cross-user set insert was accepted';
  exception when others then
    if sqlstate <> '42501'
      and position('Set log must belong to an existing session exercise' in sqlerrm) = 0 then
      raise;
    end if;
  end;
  begin
    perform public.start_or_resume_training_session(first_user_slot, date '2026-10-13');
    raise exception 'Cross-user start RPC accepted another athlete slot';
  exception when others then
    if position('Training slot is not available to this user' in sqlerrm) = 0 then
      raise;
    end if;
  end;
  begin
    perform public.complete_training_session(first_user_session);
    raise exception 'Cross-user completion RPC accepted another athlete session';
  exception when others then
    if position('Session is not available for completion' in sqlerrm) = 0 then
      raise;
    end if;
  end;
  begin
    perform public.delete_training_set_log((
      select id from public.training_set_logs where training_session_exercise_id = first_user_session_exercise limit 1
    ));
    raise exception 'Cross-user set-delete RPC accepted another athlete set';
  exception when others then
    if position('Set log is not available for deletion' in sqlerrm) = 0 then
      raise;
    end if;
  end;
  if (select count(*) from public.training_programs where id = second_user_program and user_id = auth.uid()) <> 1 then
    raise exception 'Second athlete programme ownership failed';
  end if;
end;
$$;

reset role;

\set ON_ERROR_STOP on

-- This file is intentionally executed only after 0001–0010 baseline tests and
-- the unapplied 0011 proposal inside the disposable container.
do $$
begin
  if not has_function_privilege('authenticated', 'public.confirm_training_session_substitution(uuid,uuid,text,integer,uuid,boolean)', 'execute')
    or not has_function_privilege('authenticated', 'public.clear_training_slot_exercise_preference(uuid,text)', 'execute')
    or not has_function_privilege('authenticated', 'public.start_or_resume_training_session(uuid,date)', 'execute') then
    raise exception 'Authenticated substitution RPC grant is missing';
  end if;
  if has_function_privilege('anon', 'public.confirm_training_session_substitution(uuid,uuid,text,integer,uuid,boolean)', 'execute')
    or has_function_privilege('anon', 'public.clear_training_slot_exercise_preference(uuid,text)', 'execute')
    or has_function_privilege('anon', 'public.start_or_resume_training_session(uuid,date)', 'execute')
    or has_function_privilege('authenticated', 'public.select_training_session_alternative(uuid,uuid)', 'execute')
    or has_function_privilege('service_role', 'public.select_training_session_alternative(uuid,uuid)', 'execute') then
    raise exception 'Substitution function permissions are too broad';
  end if;
  if exists (
    select 1
    from pg_proc procedure
    cross join lateral aclexplode(coalesce(procedure.proacl, acldefault('f', procedure.proowner))) privilege
    where procedure.oid = 'public.select_training_session_alternative(uuid,uuid)'::regprocedure
      and privilege.grantee = 0 and privilege.privilege_type = 'EXECUTE'
  ) then
    raise exception 'PUBLIC retains EXECUTE on the old unaudited selector';
  end if;
  if not has_function_privilege('postgres', 'public.select_training_session_alternative(uuid,uuid)', 'execute') then
    raise exception 'Migration runner owner unexpectedly lost old selector privilege';
  end if;
  if has_table_privilege('authenticated', 'public.training_session_exercises', 'insert,update,delete')
    or has_table_privilege('authenticated', 'public.training_set_logs', 'insert,update,delete') then
    raise exception 'Direct rebuilt session DML remains available';
  end if;
  if has_function_privilege('authenticated', 'public.snapshot_training_session_exercise_original()', 'execute') then
    raise exception 'Original-snapshot trigger helper has browser EXECUTE privilege';
  end if;
end;
$$;

set role anon;
do $$
begin
  begin
    perform public.confirm_training_session_substitution(null, null, 'test', 0, gen_random_uuid(), false);
    raise exception 'Anonymous caller executed confirmed substitution RPC';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

do $$
declare
  v_slot uuid;
  v_session record;
  v_next_session record;
  v_session_exercise record;
  v_default uuid;
  v_alternative uuid;
  v_original_exercise uuid;
  v_alternative_exercise uuid;
  v_next_session_exercise uuid;
  v_request uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  v_result record;
  v_event_count integer;
  v_current_option uuid;
  v_current_revision integer;
  v_preference_option uuid;
begin
  select slot.id into v_slot
  from public.training_program_slots slot
  join public.training_programs program on program.id = slot.program_id
  where program.user_id = auth.uid() and program.is_active and slot.weekday = 1;
  if v_slot is null then raise exception 'Athlete A fixture slot is unavailable'; end if;
  select * into v_session from public.start_or_resume_training_session(v_slot, date '2026-11-02');
  select se.*, option.exercise_id as current_exercise_id into v_session_exercise
  from public.training_session_exercises se
  join public.training_slot_exercises option on option.id = se.training_slot_exercise_id
  where se.training_session_id = v_session.id
    and option.role_key = 'incline-press';
  v_default := v_session_exercise.training_slot_exercise_id;
  v_original_exercise := v_session_exercise.current_exercise_id;
  select option.id, option.exercise_id into v_alternative, v_alternative_exercise
  from public.training_slot_exercises option
  join public.exercise_library exercise on exercise.id = option.exercise_id
  where option.training_slot_id = v_slot and option.role_key = 'incline-press'
    and option.id <> v_default and exercise.slug = 'incline-dumbbell-press';

  if v_session_exercise.original_training_slot_exercise_id <> v_default
    or v_session_exercise.original_exercise_id <> v_original_exercise
    or v_session_exercise.original_exercise_name_snapshot is null
    or v_session_exercise.selection_revision <> 0 then
    raise exception 'New session did not capture an immutable original prescription snapshot';
  end if;

  select * into v_result from public.confirm_training_session_substitution(
    v_session_exercise.id, v_alternative, 'The incline barbell station is unavailable.', 0, v_request, true
  );
  if v_result.exercise_id <> v_alternative_exercise or v_result.selection_revision <> 1 then
    raise exception 'Confirmed substitution did not select the requested actual exercise';
  end if;
  if (select count(*) from public.training_session_exercise_substitutions where training_session_exercise_id = v_session_exercise.id) <> 1 then
    raise exception 'Confirmed substitution did not create exactly one audit event';
  end if;
  if (select original_exercise_id from public.training_session_exercises where id = v_session_exercise.id) <> v_original_exercise then
    raise exception 'Confirmed substitution changed original exercise snapshot';
  end if;
  if (select count(*) from public.training_slot_exercise_preferences where user_id = auth.uid() and training_slot_id = v_slot and role_key = 'incline-press' and preferred_training_slot_exercise_id = v_alternative) <> 1 then
    raise exception 'Confirmed preference was not saved';
  end if;

  -- Exact retries return the original result without adding an event or
  -- re-writing a preference.
  select * into v_result from public.confirm_training_session_substitution(
    v_session_exercise.id, v_alternative, 'The incline barbell station is unavailable.', 0, v_request, true
  );
  if v_result.selection_revision <> 1
    or (select count(*) from public.training_session_exercise_substitutions where training_session_exercise_id = v_session_exercise.id) <> 1 then
    raise exception 'Exact idempotent substitution retry was not stable';
  end if;
  -- Whitespace-only reason differences are identical after normalization.
  select * into v_result from public.confirm_training_session_substitution(
    v_session_exercise.id, v_alternative, ' The incline barbell station is unavailable. ', 0, v_request, true
  );
  if v_result.selection_revision <> 1
    or (select count(*) from public.training_session_exercise_substitutions where training_session_exercise_id = v_session_exercise.id) <> 1 then
    raise exception 'Idempotent substitution retry was not stable';
  end if;

  select count(*) into v_event_count
  from public.training_session_exercise_substitutions
  where training_session_exercise_id = v_session_exercise.id;
  select selected_training_slot_exercise_id into v_preference_option
  from public.training_session_exercise_substitutions
  where training_session_exercise_id = v_session_exercise.id;
  select training_slot_exercise_id, selection_revision
  into v_current_option, v_current_revision
  from public.training_session_exercises where id = v_session_exercise.id;
  if (select preferred_training_slot_exercise_id from public.training_slot_exercise_preferences
      where user_id = auth.uid() and training_slot_id = v_slot and role_key = 'incline-press') <> v_preference_option then
    raise exception 'Initial preference state was not captured';
  end if;

  begin
    perform public.confirm_training_session_substitution(v_session_exercise.id, v_default, 'Different request payload.', 0, v_request, false);
    raise exception 'Request ID was reused for a different substitution';
  exception when others then
    if position('Request ID was already used for a different substitution' in sqlerrm) = 0 then raise; end if;
  end;
  if (select count(*) from public.training_session_exercise_substitutions where training_session_exercise_id = v_session_exercise.id) <> v_event_count
    or (select training_slot_exercise_id from public.training_session_exercises where id = v_session_exercise.id) <> v_current_option
    or (select selection_revision from public.training_session_exercises where id = v_session_exercise.id) <> v_current_revision
    or (select preferred_training_slot_exercise_id from public.training_slot_exercise_preferences where user_id = auth.uid() and training_slot_id = v_slot and role_key = 'incline-press') <> v_preference_option then
    raise exception 'Selected-option request mismatch changed substitution state';
  end if;
  begin
    perform public.confirm_training_session_substitution(v_session_exercise.id, v_alternative, 'The incline barbell station is unavailable.', 1, v_request, true);
    raise exception 'Request ID was reused with a different expected revision';
  exception when others then
    if position('Request ID was already used for a different substitution' in sqlerrm) = 0 then raise; end if;
  end;
  if (select count(*) from public.training_session_exercise_substitutions where training_session_exercise_id = v_session_exercise.id) <> v_event_count
    or (select training_slot_exercise_id from public.training_session_exercises where id = v_session_exercise.id) <> v_current_option
    or (select selection_revision from public.training_session_exercises where id = v_session_exercise.id) <> v_current_revision
    or (select preferred_training_slot_exercise_id from public.training_slot_exercise_preferences where user_id = auth.uid() and training_slot_id = v_slot and role_key = 'incline-press') <> v_preference_option then
    raise exception 'Revision request mismatch changed substitution state';
  end if;
  begin
    perform public.confirm_training_session_substitution(v_session_exercise.id, v_alternative, 'A different reason.', 0, v_request, true);
    raise exception 'Request ID was reused with a different reason';
  exception when others then
    if position('Request ID was already used for a different substitution' in sqlerrm) = 0 then raise; end if;
  end;
  if (select count(*) from public.training_session_exercise_substitutions where training_session_exercise_id = v_session_exercise.id) <> v_event_count
    or (select training_slot_exercise_id from public.training_session_exercises where id = v_session_exercise.id) <> v_current_option
    or (select selection_revision from public.training_session_exercises where id = v_session_exercise.id) <> v_current_revision
    or (select preferred_training_slot_exercise_id from public.training_slot_exercise_preferences where user_id = auth.uid() and training_slot_id = v_slot and role_key = 'incline-press') <> v_preference_option then
    raise exception 'Reason request mismatch changed substitution state';
  end if;
  begin
    perform public.confirm_training_session_substitution(v_session_exercise.id, v_alternative, 'The incline barbell station is unavailable.', 0, v_request, false);
    raise exception 'Request ID was reused with a different preference choice';
  exception when others then
    if position('Request ID was already used for a different substitution' in sqlerrm) = 0 then raise; end if;
  end;
  if (select count(*) from public.training_session_exercise_substitutions where training_session_exercise_id = v_session_exercise.id) <> v_event_count
    or (select training_slot_exercise_id from public.training_session_exercises where id = v_session_exercise.id) <> v_current_option
    or (select selection_revision from public.training_session_exercises where id = v_session_exercise.id) <> v_current_revision
    or (select preferred_training_slot_exercise_id from public.training_slot_exercise_preferences where user_id = auth.uid() and training_slot_id = v_slot and role_key = 'incline-press') <> v_preference_option then
    raise exception 'Preference-choice request mismatch changed substitution state';
  end if;
  begin
    perform public.confirm_training_session_substitution(v_session_exercise.id, v_default, 'Stale selection.', 0, gen_random_uuid(), false);
    raise exception 'Stale revision was accepted';
  exception when others then
    if position('Exercise selection changed; refresh before confirming' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.confirm_training_session_substitution(v_session_exercise.id, v_default, '', 1, gen_random_uuid(), false);
    raise exception 'Empty substitution reason was accepted';
  exception when others then
    if position('valid confirmation' in sqlerrm) = 0 then raise; end if;
  end;

  -- A saved preference changes only a future session for this same role.
  perform public.complete_training_session(v_session.id);
  select * into v_next_session from public.start_or_resume_training_session(v_slot, date '2026-11-09');
  if (select training_slot_exercise_id from public.training_session_exercises se
      join public.training_slot_exercises option on option.id = se.training_slot_exercise_id
      where se.training_session_id = v_next_session.id and option.role_key = 'incline-press') <> v_alternative then
    raise exception 'Future session did not use confirmed preference';
  end if;
  select se.id into v_next_session_exercise
  from public.training_session_exercises se
  join public.training_slot_exercises option on option.id = se.training_slot_exercise_id
  where se.training_session_id = v_next_session.id and option.role_key = 'incline-press';
  perform public.save_training_set_log(
    v_next_session_exercise,
    'working'::text,
    1::smallint,
    52.5::numeric,
    null::numeric,
    10::smallint,
    2::numeric,
    null::text
  );
  if (select count(*) from public.training_set_logs where training_session_exercise_id = v_next_session_exercise and set_kind = 'working') <> 1 then
    raise exception 'Existing authenticated set-log RPC stopped working after DML revocation';
  end if;
  begin
    perform public.confirm_training_session_substitution(v_next_session_exercise, v_default, 'Too late after a logged set.', 0, gen_random_uuid(), false);
    raise exception 'Substitution was accepted after a set was logged';
  exception when others then
    if position('Exercise selection cannot change after sets have been logged' in sqlerrm) = 0 then raise; end if;
  end;

  perform public.clear_training_slot_exercise_preference(v_slot, 'incline-press');
  if exists (select 1 from public.training_slot_exercise_preferences where user_id = auth.uid() and training_slot_id = v_slot and role_key = 'incline-press') then
    raise exception 'Preference clear did not remove only the requested preference';
  end if;

  -- Direct mutation and the old unaudited RPC must now fail.
  begin
    update public.training_session_exercises set exercise_id = v_original_exercise where id = v_session_exercise.id;
    raise exception 'Direct session exercise mutation was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.select_training_session_alternative(v_session_exercise.id, v_default);
    raise exception 'Old unaudited selector remained executable';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- The proposal transaction must roll back fully if its confirmation path fails.
do $$
declare
  v_before integer;
  v_after integer;
begin
  select count(*) into v_before from public.training_session_exercise_substitutions;
  begin
    perform public.confirm_training_session_substitution(
      '00000000-0000-0000-0000-000000000000',
      '00000000-0000-0000-0000-000000000000',
      'No owned session.', 0, gen_random_uuid(), false
    );
  exception when others then
    if position('Session exercise is unavailable' in sqlerrm) = 0 then raise; end if;
  end;
  select count(*) into v_after from public.training_session_exercise_substitutions;
  if v_before <> v_after then raise exception 'Failed confirmation changed substitution events'; end if;
end;
$$;

reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
declare
  v_first_user_session_exercise uuid;
  v_first_user_option uuid;
begin
  select se.id, se.training_slot_exercise_id into v_first_user_session_exercise, v_first_user_option
  from public.training_session_exercises se
  join public.training_sessions s on s.id = se.training_session_id
  where s.user_id = '11111111-1111-1111-1111-111111111111'
  order by se.created_at limit 1;
  if (select count(*) from public.training_session_exercise_substitutions) <> 0 then
    raise exception 'RLS exposed another athlete substitution event';
  end if;
  begin
    perform public.confirm_training_session_substitution(v_first_user_session_exercise, v_first_user_option, 'Cross-user attempt.', 0, gen_random_uuid(), false);
    raise exception 'Cross-user substitution confirmation was accepted';
  exception when others then
    if position('Session exercise is unavailable' in sqlerrm) = 0 then raise; end if;
  end;
end;
$$;
reset role;

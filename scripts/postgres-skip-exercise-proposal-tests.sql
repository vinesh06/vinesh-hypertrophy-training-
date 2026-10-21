-- Executable assertions for proposal 0016. Run only in the disposable
-- PostgreSQL harness after migrations 0001–0010 and proposals 0011, 0012,
-- and 0014. All fixtures below exist solely in that disposable database.
\set ON_ERROR_STOP on

do $$
begin
  if not has_function_privilege('authenticated', 'public.set_training_session_exercise_skipped(uuid,boolean,text)', 'execute')
    or has_function_privilege('anon', 'public.set_training_session_exercise_skipped(uuid,boolean,text)', 'execute')
    or has_function_privilege('service_role', 'public.set_training_session_exercise_skipped(uuid,boolean,text)', 'execute') then
    raise exception 'Skip RPC grants are incorrect';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'set_training_session_exercise_skipped'
      and p.prosecdef and p.proconfig @> array['search_path=public']
  ) then
    raise exception 'Skip RPC must be SECURITY DEFINER with a fixed search path';
  end if;
  insert into auth.users(id, email) values
    ('33333333-3333-3333-3333-333333333333', 'skip-owner@example.test'),
    ('44444444-4444-4444-4444-444444444444', 'skip-other@example.test')
  on conflict (id) do nothing;
end;
$$;

set role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);

do $$
declare
  v_owner uuid := auth.uid();
  v_program uuid;
  v_slot uuid;
  v_default_option uuid;
  v_alternative_option uuid;
  v_session uuid;
  v_session_exercise uuid;
  v_actual_exercise uuid;
  v_logging_unit text;
  v_target_sets smallint;
  v_rep_max smallint;
  v_rir numeric;
  v_other_exercise record;
  v_set_number smallint;
  v_before_volume bigint;
  v_after_volume bigint;
  v_mapping_count bigint;
  v_cross_user_error text;
begin
  select public.install_vinesh_hypertrophy_v2_program() into v_program;
  if v_program is null then raise exception 'Disposable owner could not install V2'; end if;

  select slot.id, current_option.id, alternative.id
  into v_slot, v_default_option, v_alternative_option
  from public.training_program_slots slot
  join public.training_slot_exercises current_option
    on current_option.training_slot_id = slot.id and current_option.is_default
  join public.training_slot_exercises alternative
    on alternative.training_slot_id = slot.id
   and alternative.role_key = current_option.role_key
   and alternative.id <> current_option.id
  where slot.program_id = v_program
  order by slot.weekday, current_option.order_index, alternative.order_index
  limit 1;
  if v_slot is null then raise exception 'V2 fixture requires a permitted alternative'; end if;

  select coalesce(sum(working_sets), 0) into v_before_volume from public.training_muscle_volume();
  select id into v_session
  from public.start_or_resume_training_session(v_slot, date '2099-01-16');
  select se.id into v_session_exercise
  from public.training_session_exercises se
  where se.training_session_id = v_session and se.training_slot_exercise_id = v_default_option;
  if v_session_exercise is null then raise exception 'Session did not snapshot the default exercise'; end if;

  -- A missing set or skip blocks completion server-side, not only in the UI.
  begin
    perform public.complete_training_session(v_session);
    raise exception 'Unfinished session completed';
  exception when others then
    if position('Complete or explicitly skip every exercise' in sqlerrm) = 0 then raise; end if;
  end;

  -- An owner can skip without any fake set record, then undo and re-skip.
  perform public.set_training_session_exercise_skipped(v_session_exercise, true, 'Equipment unavailable');
  if not exists (select 1 from public.training_session_exercises where id = v_session_exercise and skipped_at is not null and skipped_reason = 'Equipment unavailable')
    or exists (select 1 from public.training_set_logs where training_session_exercise_id = v_session_exercise) then
    raise exception 'Skip did not persist independently of set logs';
  end if;

  -- A foreign authenticated user cannot alter the owner session even with its ID.
  perform set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
  begin
    perform public.set_training_session_exercise_skipped(v_session_exercise, false, null);
    raise exception 'Cross-user skip was accepted';
  exception when others then
    v_cross_user_error := sqlerrm;
    if position('Session exercise is unavailable' in v_cross_user_error) = 0 then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, false);

  -- A skipped exercise cannot receive a set or be substituted. Undo restores
  -- only its active-session state; it still has no performance logs.
  begin
    perform public.save_training_set_log(v_session_exercise, 'working'::text, 1::smallint, 50::numeric, null::numeric, 8::smallint, 2::numeric, null::text);
    raise exception 'Skipped exercise accepted a set log';
  exception when others then
    if position('Undo the exercise skip before logging sets' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.confirm_training_session_substitution(v_session_exercise, v_alternative_option, 'Disposable skipped-exercise check', 0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
    raise exception 'Skipped exercise accepted a substitution';
  exception when others then
    if position('Undo the exercise skip before changing its selection' in sqlerrm) = 0 then raise; end if;
  end;
  perform public.set_training_session_exercise_skipped(v_session_exercise, false, null);
  if exists (select 1 from public.training_session_exercises where id = v_session_exercise and (skipped_at is not null or skipped_reason is not null)) then
    raise exception 'Undo skip did not clear the explicit skipped state';
  end if;

  -- Normal substitution and ordinary set logging still work once not skipped.
  perform public.confirm_training_session_substitution(v_session_exercise, v_alternative_option, 'Disposable normal substitution check', 0, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', false);
  select se.exercise_id, library.logging_unit, se.target_sets, se.rep_max, se.rir_target
  into v_actual_exercise, v_logging_unit, v_target_sets, v_rep_max, v_rir
  from public.training_session_exercises se join public.exercise_library library on library.id = se.exercise_id
  where se.id = v_session_exercise;
  for v_set_number in 1..v_target_sets loop
    perform public.save_training_set_log(
      v_session_exercise, 'working'::text, v_set_number::smallint,
      case when v_logging_unit = 'external_load_kg' then 100::numeric else null::numeric end,
      case when v_logging_unit = 'assistance_kg' then 20::numeric else null::numeric end,
      v_rep_max, v_rir, null::text
    );
  end loop;
  if (select count(*) from public.training_set_logs where training_session_exercise_id = v_session_exercise and set_kind = 'working') <> v_target_sets then
    raise exception 'Normal working-set logging changed after skip support';
  end if;

  -- Resolve every remaining exercise with an explicit skip. No skipped row may
  -- acquire a log; the completed session therefore contains actual training
  -- only for the one ordinary exercise above.
  for v_other_exercise in
    select id from public.training_session_exercises
    where training_session_id = v_session and id <> v_session_exercise
    order by order_index
  loop
    perform public.set_training_session_exercise_skipped(v_other_exercise.id, true, null);
  end loop;
  if exists (
    select 1 from public.training_session_exercises se
    where se.training_session_id = v_session and se.id <> v_session_exercise
      and (se.skipped_at is null or exists (select 1 from public.training_set_logs sl where sl.training_session_exercise_id = se.id))
  ) then
    raise exception 'Skipped session exercises were not cleanly resolved';
  end if;

  perform public.complete_training_session(v_session);
  if not exists (select 1 from public.training_sessions where id = v_session and completed_at is not null) then
    raise exception 'All-completed-or-skipped session did not complete';
  end if;

  -- Completed sessions remain immutable through every write RPC.
  begin
    perform public.set_training_session_exercise_skipped(v_session_exercise, true, null);
    raise exception 'Completed session accepted skip mutation';
  exception when others then
    if position('Session exercise is unavailable' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.save_training_set_log(v_session_exercise, 'working'::text, 1::smallint, 101::numeric, null::numeric, v_rep_max, v_rir, null::text);
    raise exception 'Completed session accepted set mutation';
  exception when others then
    if position('Session exercise is not available for logging' in sqlerrm) = 0 then raise; end if;
  end;

  -- History, PRs, previous-performance, and volume are all derived from real
  -- working logs. The skipped rows contribute neither logs nor volume.
  select count(*) into v_mapping_count from public.exercise_library_muscles where exercise_id = v_actual_exercise;
  select coalesce(sum(working_sets), 0) into v_after_volume from public.training_muscle_volume();
  if v_after_volume - v_before_volume <> v_target_sets * v_mapping_count then
    raise exception 'Skipped exercises changed working-set volume';
  end if;
  if not exists (select 1 from public.training_exercise_history(v_actual_exercise) where session_id = v_session)
    or exists (
      select 1 from public.training_session_exercises skipped
      join public.training_exercise_history(skipped.exercise_id) history on history.session_id = v_session
      where skipped.training_session_id = v_session and skipped.id <> v_session_exercise
    )
    or not exists (select 1 from public.training_previous_performance(v_actual_exercise) where session_id = v_session)
    or not exists (select 1 from public.training_personal_records() where exercise_id = v_actual_exercise) then
    raise exception 'Skipped exercises appeared as performed training in history, progression, or PRs';
  end if;
end;
$$;

reset role;

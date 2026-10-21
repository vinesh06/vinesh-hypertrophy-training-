-- PROPOSAL ONLY — DO NOT APPLY WITHOUT EXPLICIT APPROVAL.
--
-- Forward-only follow-up to the already-applied 0014/0015 schema. It adds an
-- explicit, audited skipped state to active rebuilt-session exercises. It does
-- not alter programmes, historical set logs, or any existing account data.

begin;

alter table public.training_session_exercises
  add column if not exists skipped_at timestamptz,
  add column if not exists skipped_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.training_session_exercises'::regclass
      and conname = 'training_session_exercises_skip_state'
  ) then
    alter table public.training_session_exercises
      add constraint training_session_exercises_skip_state check (
        (skipped_at is null and skipped_reason is null)
        or (skipped_at is not null and (skipped_reason is null or char_length(btrim(skipped_reason)) between 1 and 400))
      ) not valid;
  end if;
end;
$$;

create or replace function public.set_training_session_exercise_skipped(
  p_training_session_exercise_id uuid,
  p_is_skipped boolean,
  p_reason text default null
)
returns table (id uuid, skipped_at timestamptz, skipped_reason text)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_session_exercise public.training_session_exercises%rowtype;
  v_normalized_reason text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_is_skipped is null then raise exception 'Choose whether to skip this exercise'; end if;
  if not p_is_skipped and p_reason is not null then raise exception 'A skip reason can only be saved while skipping an exercise'; end if;
  v_normalized_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if p_is_skipped and v_normalized_reason is not null and char_length(v_normalized_reason) > 400 then
    raise exception 'Skip reason must be 400 characters or fewer';
  end if;

  select se.* into v_session_exercise
  from public.training_session_exercises se
  join public.training_sessions s on s.id = se.training_session_id
  where se.id = p_training_session_exercise_id
    and s.user_id = v_user_id
    and s.completed_at is null
  for update of se, s;
  if v_session_exercise.id is null then raise exception 'Session exercise is unavailable'; end if;

  if p_is_skipped and exists (
    select 1 from public.training_set_logs
    where training_session_exercise_id = v_session_exercise.id
  ) then
    raise exception 'Exercise cannot be skipped after sets have been logged';
  end if;

  return query
  update public.training_session_exercises se
  set skipped_at = case when p_is_skipped then coalesce(se.skipped_at, now()) else null end,
      skipped_reason = case when p_is_skipped then v_normalized_reason else null end
  where se.id = v_session_exercise.id
  returning se.id, se.skipped_at, se.skipped_reason;
end;
$$;

-- Lock the same active session/exercise rows as the skip RPC. This makes a
-- simultaneous set save and skip serialize, so neither path can create fake
-- performance data after a skip or alter a completed session.
create or replace function public.save_training_set_log(
  p_training_session_exercise_id uuid,
  p_set_kind text,
  p_set_number smallint,
  p_load_kg numeric,
  p_assistance_kg numeric,
  p_reps smallint,
  p_rir_actual numeric,
  p_notes text default null
)
returns table (
  id uuid,
  training_session_exercise_id uuid,
  set_kind text,
  set_number smallint,
  load_kg numeric,
  assistance_kg numeric,
  reps smallint,
  rir_actual numeric,
  notes text
)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_session_exercise public.training_session_exercises%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_set_kind not in ('warmup', 'working') then raise exception 'Set kind must be warmup or working'; end if;
  select se.* into v_session_exercise
  from public.training_session_exercises se
  join public.training_sessions s on s.id = se.training_session_id
  where se.id = p_training_session_exercise_id
    and s.user_id = v_user_id
    and s.completed_at is null
  for update of se, s;
  if v_session_exercise.id is null then raise exception 'Session exercise is not available for logging'; end if;
  if v_session_exercise.skipped_at is not null then raise exception 'Undo the exercise skip before logging sets'; end if;

  return query
  insert into public.training_set_logs (
    training_session_exercise_id, set_kind, set_number, load_kg,
    assistance_kg, reps, rir_actual, notes
  ) values (
    p_training_session_exercise_id, p_set_kind, p_set_number, p_load_kg,
    p_assistance_kg, p_reps, p_rir_actual, p_notes
  )
  on conflict on constraint training_set_logs_one_set_per_kind do update
  set load_kg = excluded.load_kg,
      assistance_kg = excluded.assistance_kg,
      reps = excluded.reps,
      rir_actual = excluded.rir_actual,
      notes = excluded.notes
  returning training_set_logs.id, training_set_logs.training_session_exercise_id,
    training_set_logs.set_kind, training_set_logs.set_number,
    training_set_logs.load_kg, training_set_logs.assistance_kg,
    training_set_logs.reps, training_set_logs.rir_actual, training_set_logs.notes;
end;
$$;

-- A session may complete only after every prescribed exercise has either its
-- ordinary working sets or an explicit skip. Skipped exercises have no set
-- logs and therefore remain absent from volume, PR, and progression queries.
create or replace function public.complete_training_session(p_training_session_id uuid)
returns table (id uuid, completed_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.training_sessions%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select * into v_session
  from public.training_sessions s
  where s.id = p_training_session_id and s.user_id = v_user_id
  for update;
  if v_session.id is null then raise exception 'Session is not available for completion'; end if;
  if v_session.completed_at is not null then
    return query select v_session.id, v_session.completed_at;
    return;
  end if;

  perform 1 from public.training_session_exercises se
  where se.training_session_id = v_session.id
  for update;
  if exists (
    select 1
    from public.training_session_exercises se
    where se.training_session_id = v_session.id
      and se.skipped_at is null
      and (
        select count(*)
        from public.training_set_logs sl
        where sl.training_session_exercise_id = se.id
          and sl.set_kind = 'working'
      ) < se.target_sets
  ) then
    raise exception 'Complete or explicitly skip every exercise before finishing this workout';
  end if;

  return query
  update public.training_sessions s
  set completed_at = now()
  where s.id = v_session.id
  returning s.id, s.completed_at;
end;
$$;

-- Keep 0014's V2 snapshot and substitution-audit semantics, while refusing a
-- substitution after an exercise is explicitly skipped.
create or replace function public.confirm_training_session_substitution(
  p_training_session_exercise_id uuid,
  p_selected_training_slot_exercise_id uuid,
  p_reason text,
  p_expected_revision integer,
  p_request_id uuid,
  p_save_as_preference boolean default false
)
returns table (id uuid, exercise_id uuid, exercise_name_snapshot text, training_slot_exercise_id uuid, selection_revision integer)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_session_exercise public.training_session_exercises%rowtype;
  v_selected public.training_slot_exercises%rowtype;
  v_existing public.training_session_exercise_substitutions%rowtype;
  v_role_key text;
  v_normalized_reason text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_request_id is null or p_expected_revision is null or p_save_as_preference is null or char_length(btrim(coalesce(p_reason, ''))) not between 1 and 400 then
    raise exception 'A valid confirmation, revision, request ID, and reason are required';
  end if;
  v_normalized_reason := btrim(p_reason);
  select se.* into v_session_exercise from public.training_session_exercises se
  join public.training_sessions s on s.id = se.training_session_id
  where se.id = p_training_session_exercise_id and s.user_id = v_user_id and s.completed_at is null
  for update of se, s;
  if v_session_exercise.id is null then raise exception 'Session exercise is unavailable'; end if;
  select * into v_existing from public.training_session_exercise_substitutions where training_session_exercise_id = p_training_session_exercise_id and request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.selected_training_slot_exercise_id <> p_selected_training_slot_exercise_id or v_existing.expected_revision <> p_expected_revision or v_existing.reason is distinct from v_normalized_reason or v_existing.save_as_preference is distinct from p_save_as_preference then raise exception 'Request ID was already used for a different substitution'; end if;
    return query select se.id, se.exercise_id, se.exercise_name_snapshot, se.training_slot_exercise_id, se.selection_revision from public.training_session_exercises se where se.id = p_training_session_exercise_id;
    return;
  end if;
  if v_session_exercise.skipped_at is not null then raise exception 'Undo the exercise skip before changing its selection'; end if;
  if exists (select 1 from public.training_set_logs where training_session_exercise_id = p_training_session_exercise_id) then raise exception 'Exercise selection cannot change after sets have been logged'; end if;
  if v_session_exercise.selection_revision <> p_expected_revision then raise exception 'Exercise selection changed; refresh before confirming'; end if;
  select selected.* into v_selected from public.training_slot_exercises selected
  join public.training_sessions s on s.id = v_session_exercise.training_session_id
  join public.training_slot_exercises current_option on current_option.id = v_session_exercise.training_slot_exercise_id
  where selected.id = p_selected_training_slot_exercise_id and selected.training_slot_id = s.training_slot_id and selected.role_key = current_option.role_key;
  if v_selected.id is null or v_selected.id = v_session_exercise.training_slot_exercise_id then raise exception 'Selected alternative is not available for this session role'; end if;
  select option.role_key into v_role_key from public.training_slot_exercises option where option.id = v_selected.id;
  insert into public.training_session_exercise_substitutions(training_session_exercise_id, previous_training_slot_exercise_id, selected_training_slot_exercise_id, reason, expected_revision, request_id, save_as_preference)
  values (v_session_exercise.id, v_session_exercise.training_slot_exercise_id, v_selected.id, v_normalized_reason, p_expected_revision, p_request_id, p_save_as_preference);
  update public.training_session_exercises se
  set training_slot_exercise_id = v_selected.id, exercise_id = v_selected.exercise_id, exercise_name_snapshot = exercise.display_name,
      target_sets = v_selected.target_sets, rep_min = v_selected.rep_min, rep_max = v_selected.rep_max, rir_target = v_selected.rir_target,
      rest_seconds = v_selected.rest_seconds, progression_increment_kg = v_selected.progression_increment_kg,
      prescription_label = v_selected.prescription_label, execution_cue = v_selected.execution_cue,
      working_set_prescriptions = v_selected.working_set_prescriptions, selection_revision = se.selection_revision + 1
  from public.exercise_library exercise where se.id = v_session_exercise.id and exercise.id = v_selected.exercise_id;
  if p_save_as_preference then
    insert into public.training_slot_exercise_preferences(user_id, training_slot_id, role_key, preferred_training_slot_exercise_id)
    select v_user_id, s.training_slot_id, v_role_key, v_selected.id from public.training_sessions s where s.id = v_session_exercise.training_session_id
    on conflict (user_id, training_slot_id, role_key) do update set preferred_training_slot_exercise_id = excluded.preferred_training_slot_exercise_id, updated_at = now();
  end if;
  return query select se.id, se.exercise_id, se.exercise_name_snapshot, se.training_slot_exercise_id, se.selection_revision from public.training_session_exercises se where se.id = v_session_exercise.id;
end;
$$;

revoke all on function public.set_training_session_exercise_skipped(uuid, boolean, text) from public, anon;
grant execute on function public.set_training_session_exercise_skipped(uuid, boolean, text) to authenticated;
revoke all on function public.save_training_set_log(uuid, text, smallint, numeric, numeric, smallint, numeric, text) from public, anon;
grant execute on function public.save_training_set_log(uuid, text, smallint, numeric, numeric, smallint, numeric, text) to authenticated;
revoke all on function public.complete_training_session(uuid) from public, anon;
grant execute on function public.complete_training_session(uuid) to authenticated;
revoke all on function public.confirm_training_session_substitution(uuid, uuid, text, integer, uuid, boolean) from public, anon;
grant execute on function public.confirm_training_session_substitution(uuid, uuid, text, integer, uuid, boolean) to authenticated;

commit;

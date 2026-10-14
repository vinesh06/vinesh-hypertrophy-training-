-- PROPOSAL ONLY — DO NOT APPLY WITHOUT EXPLICIT APPROVAL.
--
-- Additive historical-workout entry for the rebuilt training system.  It never
-- touches legacy workout tables or reuses an unfinished live session.
-- Requires the approved 0010 foundation and 0011 substitution proposal first.

begin;

-- Historical dates use the product's fixed training calendar timezone. Browser
-- locale and profile fields are not authority for server-side future-date checks.
-- This is deliberately not a per-user setting: changing client/profile metadata
-- must never make a future historical workout acceptable.

alter table public.training_sessions
  add column if not exists occurred_on date,
  add column if not exists entry_kind text,
  add column if not exists historical_request_id uuid,
  add column if not exists historical_request_fingerprint text;

alter table public.training_sessions
  add constraint training_sessions_entry_kind_valid
    check (entry_kind is null or entry_kind in ('live', 'historical')) not valid,
  add constraint training_sessions_historical_shape
    check ((entry_kind is distinct from 'historical') or
      (occurred_on is not null and historical_request_id is not null and historical_request_fingerprint is not null)) not valid;

create unique index training_sessions_historical_request_idx
  on public.training_sessions(user_id, historical_request_id)
  where historical_request_id is not null;
create index training_sessions_user_occurred_on_idx
  on public.training_sessions(user_id, occurred_on desc)
  where occurred_on is not null and completed_at is not null;

create or replace function public.record_completed_training_session(
  p_training_slot_id uuid,
  p_occurred_on date,
  p_request_id uuid,
  p_exercises jsonb
)
returns table (id uuid, occurred_on date, completed_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_fingerprint text;
  v_existing public.training_sessions%rowtype;
  v_session_id uuid;
  v_exercise jsonb;
  v_set jsonb;
  v_session_exercise_id uuid;
  v_option record;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_occurred_on is null or p_request_id is null then raise exception 'Historical date and request ID are required'; end if;
  -- Historical entry is strictly for completed past workouts. Rejecting the
  -- current Malaysia calendar date prevents it from racing a live session for
  -- the same user, slot, and date (the live session RPC owns that workflow).
  if p_occurred_on >= (now() at time zone 'Asia/Kuala_Lumpur')::date then raise exception 'Historical workouts must be dated before today'; end if;
  if jsonb_typeof(p_exercises) <> 'array' or jsonb_array_length(p_exercises) = 0 or jsonb_array_length(p_exercises) > 30 then raise exception 'Provide between one and thirty performed exercises'; end if;
  if not exists (select 1 from public.training_program_slots slot join public.training_programs program on program.id = slot.program_id where slot.id = p_training_slot_id and program.user_id = v_user_id and program.is_active) then raise exception 'Training slot is not available to this user'; end if;

  v_fingerprint := encode(extensions.digest(jsonb_build_object('slot', p_training_slot_id, 'occurred_on', p_occurred_on, 'exercises', p_exercises)::text, 'sha256'), 'hex');
  -- Serialise every reuse of a request UUID before comparing its immutable
  -- payload. The slot/date lock separately serialises duplicate-date checks.
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':historical-request:' || p_request_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || p_training_slot_id::text || ':' || p_occurred_on::text, 0));

  select * into v_existing from public.training_sessions session
  where session.user_id = v_user_id and session.historical_request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.training_slot_id = p_training_slot_id and v_existing.occurred_on = p_occurred_on and v_existing.historical_request_fingerprint = v_fingerprint then
      return query select v_existing.id, v_existing.occurred_on, v_existing.completed_at;
      return;
    end if;
    raise exception 'Request ID was already used for a different historical workout';
  end if;
  if exists (select 1 from public.training_sessions session where session.user_id = v_user_id and session.training_slot_id = p_training_slot_id and session.scheduled_for = p_occurred_on) then
    raise exception 'A workout already exists for this programme slot and date';
  end if;

  -- Validate every selected alternative and set before any row is inserted.
  for v_exercise in select value from jsonb_array_elements(p_exercises) loop
    select option.*, library.display_name into v_option
    from public.training_slot_exercises option join public.exercise_library library on library.id = option.exercise_id
    where option.id = nullif(v_exercise->>'training_slot_exercise_id', '')::uuid and option.training_slot_id = p_training_slot_id;
    if v_option.id is null or jsonb_typeof(v_exercise->'sets') <> 'array' or jsonb_array_length(v_exercise->'sets') = 0 then raise exception 'Each historical exercise must be a permitted option with completed sets'; end if;
    if (select count(*) from jsonb_array_elements(p_exercises) duplicate join public.training_slot_exercises other on other.id = nullif(duplicate.value->>'training_slot_exercise_id', '')::uuid where other.role_key = v_option.role_key) <> 1 then raise exception 'Only one alternative may be recorded per programme role'; end if;
  end loop;

  insert into public.training_sessions (user_id, training_slot_id, scheduled_for, started_at, completed_at, occurred_on, entry_kind, historical_request_id, historical_request_fingerprint)
  values (v_user_id, p_training_slot_id, p_occurred_on, now(), now(), p_occurred_on, 'historical', p_request_id, v_fingerprint)
  returning public.training_sessions.id into v_session_id;

  for v_exercise in select value from jsonb_array_elements(p_exercises) loop
    select option.*, library.display_name into v_option from public.training_slot_exercises option join public.exercise_library library on library.id = option.exercise_id where option.id = (v_exercise->>'training_slot_exercise_id')::uuid;
    insert into public.training_session_exercises (training_session_id, training_slot_exercise_id, exercise_id, exercise_name_snapshot, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg)
    values (v_session_id, v_option.id, v_option.exercise_id, v_option.display_name, v_option.order_index, v_option.target_sets, v_option.rep_min, v_option.rep_max, v_option.rir_target, v_option.rest_seconds, v_option.progression_increment_kg)
    returning public.training_session_exercises.id into v_session_exercise_id;
    for v_set in select value from jsonb_array_elements(v_exercise->'sets') loop
      insert into public.training_set_logs (training_session_exercise_id, set_kind, set_number, load_kg, assistance_kg, reps, rir_actual, notes)
      values (v_session_exercise_id, v_set->>'set_kind', (v_set->>'set_number')::smallint, nullif(v_set->>'load_kg', '')::numeric, nullif(v_set->>'assistance_kg', '')::numeric, (v_set->>'reps')::smallint, nullif(v_set->>'rir_actual', '')::numeric, nullif(v_set->>'notes', ''));
    end loop;
  end loop;
  return query select session.id, session.occurred_on, session.completed_at from public.training_sessions session where session.id = v_session_id;
end;
$$;

-- Keep the established RPC signatures, but make historical dates authoritative
-- for chronology. Existing rows retain their persisted scheduled_for date.
create or replace function public.training_exercise_history(p_exercise_id uuid)
returns table (session_id uuid, completed_at timestamptz, scheduled_for date, sets jsonb)
language sql security invoker set search_path = public as $$
  select session.id, session.completed_at, coalesce(session.occurred_on, session.scheduled_for) as scheduled_for,
    jsonb_agg(jsonb_build_object('set_number', set_log.set_number, 'load_kg', set_log.load_kg, 'assistance_kg', set_log.assistance_kg, 'reps', set_log.reps, 'rir_actual', set_log.rir_actual) order by set_log.set_number)
  from public.training_sessions session
  join public.training_session_exercises session_exercise on session_exercise.training_session_id = session.id
  join public.training_set_logs set_log on set_log.training_session_exercise_id = session_exercise.id
  where session.user_id = auth.uid() and session.completed_at is not null and session_exercise.exercise_id = p_exercise_id and set_log.set_kind = 'working'
  group by session.id, session.completed_at, session.scheduled_for, session.occurred_on
  order by coalesce(session.occurred_on, session.scheduled_for) desc, session.completed_at desc;
$$;

create or replace function public.training_muscle_volume(p_from date default null, p_to date default null)
returns table (muscle_name text, contribution text, working_sets bigint, credited_sets numeric, external_load_volume numeric, completed_sessions bigint)
language sql security invoker set search_path = public as $$
  select mapping.muscle_name, mapping.contribution, count(set_log.id)::bigint, sum(mapping.volume_credit)::numeric(12,2), coalesce(sum(set_log.load_kg * set_log.reps) filter (where exercise.logging_unit = 'external_load_kg'), 0)::numeric(12,2), count(distinct session.id)::bigint
  from public.training_sessions session join public.training_session_exercises session_exercise on session_exercise.training_session_id = session.id join public.exercise_library exercise on exercise.id = session_exercise.exercise_id join public.exercise_library_muscles mapping on mapping.exercise_id = exercise.id join public.training_set_logs set_log on set_log.training_session_exercise_id = session_exercise.id
  where session.user_id = auth.uid() and session.completed_at is not null and set_log.set_kind = 'working'
    and (p_from is null or coalesce(session.occurred_on, session.scheduled_for) >= p_from)
    and (p_to is null or coalesce(session.occurred_on, session.scheduled_for) <= p_to)
  group by mapping.muscle_name, mapping.contribution order by mapping.muscle_name, mapping.contribution;
$$;

create or replace function public.training_completed_sessions(p_from timestamptz default null, p_to timestamptz default null)
returns table (session_id uuid, training_slot_id uuid, completed_at timestamptz, scheduled_for date)
language sql security invoker set search_path = public as $$
  select session.id, session.training_slot_id, session.completed_at, coalesce(session.occurred_on, session.scheduled_for) as scheduled_for
  from public.training_sessions session
  where session.user_id = auth.uid() and session.completed_at is not null
    and (p_from is null or coalesce(session.occurred_on, session.scheduled_for) >= p_from::date)
    and (p_to is null or coalesce(session.occurred_on, session.scheduled_for) < p_to::date)
  order by coalesce(session.occurred_on, session.scheduled_for) desc, session.completed_at desc;
$$;

revoke all on function public.record_completed_training_session(uuid, date, uuid, jsonb) from public, anon, service_role;
grant execute on function public.record_completed_training_session(uuid, date, uuid, jsonb) to authenticated;
-- All rebuilt session writes already use SECURITY DEFINER RPCs in the current
-- adapter. Keep browser reads through RLS, but prevent bypassing this audit.
revoke insert, update, delete on public.training_sessions from public, anon, authenticated;

commit;

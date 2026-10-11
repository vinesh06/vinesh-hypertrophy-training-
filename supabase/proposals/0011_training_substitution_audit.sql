-- PROPOSAL ONLY — DO NOT APPLY WITHOUT EXPLICIT APPROVAL.
--
-- Forward-only, additive follow-up to 0010. It deliberately leaves legacy
-- training data, existing session/set logs, and old rebuilt rows untouched.
-- Existing session-exercise rows have NULL original_* fields because their
-- original selection cannot be reconstructed truthfully after the fact.

begin;

alter table public.training_session_exercises
  add column if not exists original_training_slot_exercise_id uuid references public.training_slot_exercises(id) on delete restrict,
  add column if not exists original_exercise_id uuid references public.exercise_library(id) on delete restrict,
  add column if not exists original_exercise_name_snapshot text,
  add column if not exists original_target_sets smallint,
  add column if not exists original_rep_min smallint,
  add column if not exists original_rep_max smallint,
  add column if not exists original_rir_target numeric(3,1),
  add column if not exists original_rest_seconds smallint,
  add column if not exists original_progression_increment_kg numeric(6,2),
  add column if not exists selection_revision integer not null default 0 check (selection_revision >= 0);

alter table public.training_session_exercises
  add constraint training_session_exercises_original_snapshot_shape check (
    (original_training_slot_exercise_id is null and original_exercise_id is null and original_exercise_name_snapshot is null
      and original_target_sets is null and original_rep_min is null and original_rep_max is null
      and original_rir_target is null and original_rest_seconds is null)
    or
    (original_training_slot_exercise_id is not null and original_exercise_id is not null and original_exercise_name_snapshot is not null
      and original_target_sets between 1 and 12 and original_rep_min between 1 and 100
      and original_rep_max between original_rep_min and 100 and original_rir_target between 0 and 10
      and original_rest_seconds between 30 and 900
      and (original_progression_increment_kg is null or original_progression_increment_kg between 0.01 and 100))
  ) not valid;

create table public.training_session_exercise_substitutions (
  id uuid primary key default gen_random_uuid(),
  training_session_exercise_id uuid not null references public.training_session_exercises(id) on delete cascade,
  previous_training_slot_exercise_id uuid not null references public.training_slot_exercises(id) on delete restrict,
  selected_training_slot_exercise_id uuid not null references public.training_slot_exercises(id) on delete restrict,
  reason text not null check (char_length(btrim(reason)) between 1 and 400),
  expected_revision integer not null check (expected_revision >= 0),
  request_id uuid not null,
  save_as_preference boolean not null,
  created_at timestamptz not null default now(),
  unique (training_session_exercise_id, request_id),
  check (previous_training_slot_exercise_id <> selected_training_slot_exercise_id)
);
create index training_session_exercise_substitutions_session_exercise_idx
  on public.training_session_exercise_substitutions(training_session_exercise_id, created_at desc);

create table public.training_slot_exercise_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  training_slot_id uuid not null references public.training_program_slots(id) on delete cascade,
  role_key text not null check (role_key ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  preferred_training_slot_exercise_id uuid not null references public.training_slot_exercises(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, training_slot_id, role_key)
);
create index training_slot_exercise_preferences_option_idx
  on public.training_slot_exercise_preferences(preferred_training_slot_exercise_id);
create trigger training_slot_exercise_preferences_updated_at
  before update on public.training_slot_exercise_preferences
  for each row execute function public.set_updated_at();

create or replace function public.snapshot_training_session_exercise_original()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.original_training_slot_exercise_id is null and new.original_exercise_id is null
      and new.original_exercise_name_snapshot is null and new.original_target_sets is null
      and new.original_rep_min is null and new.original_rep_max is null
      and new.original_rir_target is null and new.original_rest_seconds is null then
      new.original_training_slot_exercise_id := new.training_slot_exercise_id;
      new.original_exercise_id := new.exercise_id;
      new.original_exercise_name_snapshot := new.exercise_name_snapshot;
      new.original_target_sets := new.target_sets;
      new.original_rep_min := new.rep_min;
      new.original_rep_max := new.rep_max;
      new.original_rir_target := new.rir_target;
      new.original_rest_seconds := new.rest_seconds;
      new.original_progression_increment_kg := new.progression_increment_kg;
    end if;
  elsif new.original_training_slot_exercise_id is distinct from old.original_training_slot_exercise_id
    or new.original_exercise_id is distinct from old.original_exercise_id
    or new.original_exercise_name_snapshot is distinct from old.original_exercise_name_snapshot
    or new.original_target_sets is distinct from old.original_target_sets
    or new.original_rep_min is distinct from old.original_rep_min
    or new.original_rep_max is distinct from old.original_rep_max
    or new.original_rir_target is distinct from old.original_rir_target
    or new.original_rest_seconds is distinct from old.original_rest_seconds
    or new.original_progression_increment_kg is distinct from old.original_progression_increment_kg then
    raise exception 'Original prescription snapshots are immutable';
  end if;

  if new.original_training_slot_exercise_id is not null and not exists (
    select 1
    from public.training_slot_exercises option
    join public.exercise_library exercise on exercise.id = option.exercise_id
    join public.training_sessions session on session.id = new.training_session_id
    where option.id = new.original_training_slot_exercise_id
      and option.training_slot_id = session.training_slot_id
      and option.exercise_id = new.original_exercise_id
      and exercise.display_name = new.original_exercise_name_snapshot
      and option.target_sets = new.original_target_sets
      and option.rep_min = new.original_rep_min
      and option.rep_max = new.original_rep_max
      and option.rir_target = new.original_rir_target
      and option.rest_seconds = new.original_rest_seconds
      and option.progression_increment_kg is not distinct from new.original_progression_increment_kg
  ) then
    raise exception 'Original prescription must match a programme option for this session';
  end if;
  return new;
end;
$$;
create trigger a_training_session_exercise_original_snapshot
  before insert or update on public.training_session_exercises
  for each row execute function public.snapshot_training_session_exercise_original();

alter table public.training_session_exercise_substitutions enable row level security;
alter table public.training_slot_exercise_preferences enable row level security;
create policy "training substitution events owned" on public.training_session_exercise_substitutions
  for select to authenticated using (exists (
    select 1 from public.training_session_exercises se
    join public.training_sessions s on s.id = se.training_session_id
    where se.id = training_session_exercise_id and s.user_id = auth.uid()
  ));
create policy "training alternative preferences owned" on public.training_slot_exercise_preferences
  for select to authenticated using (user_id = auth.uid());

-- Browser writes stay on audited SECURITY DEFINER RPCs. Existing rebuilt UI
-- already uses RPCs for all writes; this must be regression-tested before use.
revoke insert, update, delete on public.training_session_exercises, public.training_set_logs from authenticated, anon;
revoke all on public.training_session_exercise_substitutions, public.training_slot_exercise_preferences from public, anon, authenticated;
grant select on public.training_session_exercise_substitutions, public.training_slot_exercise_preferences to authenticated;

create or replace function public.confirm_training_session_substitution(
  p_training_session_exercise_id uuid,
  p_selected_training_slot_exercise_id uuid,
  p_reason text,
  p_expected_revision integer,
  p_request_id uuid,
  p_save_as_preference boolean default false
)
returns table (
  id uuid, exercise_id uuid, exercise_name_snapshot text,
  training_slot_exercise_id uuid, selection_revision integer
)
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
  if p_request_id is null or p_expected_revision is null or p_save_as_preference is null
    or char_length(btrim(coalesce(p_reason, ''))) not between 1 and 400 then
    raise exception 'A valid confirmation, revision, request ID, and reason are required';
  end if;
  v_normalized_reason := btrim(p_reason);
  select se.* into v_session_exercise from public.training_session_exercises se
  join public.training_sessions s on s.id = se.training_session_id
  where se.id = p_training_session_exercise_id and s.user_id = v_user_id and s.completed_at is null
  for update of se;
  if v_session_exercise.id is null then raise exception 'Session exercise is unavailable'; end if;

  select * into v_existing from public.training_session_exercise_substitutions
  where training_session_exercise_id = p_training_session_exercise_id and request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.selected_training_slot_exercise_id <> p_selected_training_slot_exercise_id
      or v_existing.expected_revision <> p_expected_revision
      or v_existing.reason is distinct from v_normalized_reason
      or v_existing.save_as_preference is distinct from p_save_as_preference then
      raise exception 'Request ID was already used for a different substitution';
    end if;
    return query select se.id, se.exercise_id, se.exercise_name_snapshot, se.training_slot_exercise_id, se.selection_revision
      from public.training_session_exercises se where se.id = p_training_session_exercise_id;
    return;
  end if;
  if exists (select 1 from public.training_set_logs where training_session_exercise_id = p_training_session_exercise_id) then
    raise exception 'Exercise selection cannot change after sets have been logged';
  end if;
  if v_session_exercise.selection_revision <> p_expected_revision then raise exception 'Exercise selection changed; refresh before confirming'; end if;

  select selected.* into v_selected
  from public.training_slot_exercises selected
  join public.training_sessions s on s.id = v_session_exercise.training_session_id
  join public.training_slot_exercises current_option on current_option.id = v_session_exercise.training_slot_exercise_id
  where selected.id = p_selected_training_slot_exercise_id
    and selected.training_slot_id = s.training_slot_id
    and selected.role_key = current_option.role_key;
  if v_selected.id is null or v_selected.id = v_session_exercise.training_slot_exercise_id then
    raise exception 'Selected alternative is not available for this session role';
  end if;
  select option.role_key into v_role_key
  from public.training_slot_exercises option
  where option.id = v_selected.id;

  insert into public.training_session_exercise_substitutions (
    training_session_exercise_id, previous_training_slot_exercise_id,
    selected_training_slot_exercise_id, reason, expected_revision, request_id,
    save_as_preference
  ) values (
    v_session_exercise.id, v_session_exercise.training_slot_exercise_id,
    v_selected.id, v_normalized_reason, p_expected_revision, p_request_id,
    p_save_as_preference
  );
  update public.training_session_exercises se
  set training_slot_exercise_id = v_selected.id,
      exercise_id = v_selected.exercise_id,
      exercise_name_snapshot = exercise.display_name,
      target_sets = v_selected.target_sets,
      rep_min = v_selected.rep_min,
      rep_max = v_selected.rep_max,
      rir_target = v_selected.rir_target,
      rest_seconds = v_selected.rest_seconds,
      progression_increment_kg = v_selected.progression_increment_kg,
      selection_revision = se.selection_revision + 1
  from public.exercise_library exercise
  where se.id = v_session_exercise.id and exercise.id = v_selected.exercise_id;
  if p_save_as_preference then
    insert into public.training_slot_exercise_preferences (
      user_id, training_slot_id, role_key, preferred_training_slot_exercise_id
    )
    select v_user_id, s.training_slot_id, v_role_key, v_selected.id
    from public.training_sessions s where s.id = v_session_exercise.training_session_id
    on conflict (user_id, training_slot_id, role_key) do update
      set preferred_training_slot_exercise_id = excluded.preferred_training_slot_exercise_id,
          updated_at = now();
  end if;
  return query select se.id, se.exercise_id, se.exercise_name_snapshot, se.training_slot_exercise_id, se.selection_revision
    from public.training_session_exercises se where se.id = v_session_exercise.id;
end;
$$;

create or replace function public.clear_training_slot_exercise_preference(
  p_training_slot_id uuid, p_role_key text
)
returns void language plpgsql security definer set search_path = public as $$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  delete from public.training_slot_exercise_preferences preference
  using public.training_program_slots slot join public.training_programs program on program.id = slot.program_id
  where preference.user_id = v_user_id and preference.training_slot_id = p_training_slot_id
    and preference.role_key = p_role_key and slot.id = preference.training_slot_id and program.user_id = v_user_id;
  if not found then raise exception 'Preference is not available'; end if;
end;
$$;

-- Future sessions use the explicitly confirmed user preference only when it
-- belongs to the same slot/role; otherwise the established programme default.
create or replace function public.start_or_resume_training_session(
  p_training_slot_id uuid, p_scheduled_for date
)
returns table (id uuid, training_slot_id uuid, scheduled_for date, started_at timestamptz, completed_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare v_user_id uuid := auth.uid(); v_session public.training_sessions%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_scheduled_for is null then raise exception 'Scheduled date is required'; end if;
  if not exists (select 1 from public.training_program_slots slot join public.training_programs program on program.id = slot.program_id where slot.id = p_training_slot_id and program.user_id = v_user_id) then raise exception 'Training slot is not available to this user'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || p_training_slot_id::text, 0));
  select * into v_session from public.training_sessions session where session.user_id = v_user_id and session.training_slot_id = p_training_slot_id and session.completed_at is null order by session.started_at asc limit 1;
  if v_session.id is null then
    insert into public.training_sessions (user_id, training_slot_id, scheduled_for) values (v_user_id, p_training_slot_id, p_scheduled_for)
    on conflict on constraint training_sessions_user_id_training_slot_id_scheduled_for_key do update set updated_at = now() returning * into v_session;
  end if;
  with ranked_options as (
    select option.*, row_number() over (partition by option.role_key order by
      case when preference.preferred_training_slot_exercise_id = option.id then 0 when option.is_default then 1 else 2 end,
      option.order_index, option.id) as choice_rank
    from public.training_slot_exercises option
    left join public.training_slot_exercise_preferences preference
      on preference.user_id = v_user_id and preference.training_slot_id = option.training_slot_id
      and preference.role_key = option.role_key and preference.preferred_training_slot_exercise_id = option.id
    where option.training_slot_id = p_training_slot_id
  )
  insert into public.training_session_exercises (training_session_id, training_slot_exercise_id, exercise_id, exercise_name_snapshot, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg)
  select v_session.id, option.id, option.exercise_id, exercise.display_name, option.order_index, option.target_sets, option.rep_min, option.rep_max, option.rir_target, option.rest_seconds, option.progression_increment_kg
  from ranked_options option join public.exercise_library exercise on exercise.id = option.exercise_id
  where option.choice_rank = 1 and not exists (
    select 1 from public.training_session_exercises existing join public.training_slot_exercises existing_option on existing_option.id = existing.training_slot_exercise_id
    where existing.training_session_id = v_session.id and existing_option.role_key = option.role_key
  ) on conflict (training_session_id, training_slot_exercise_id) do nothing;
  return query select v_session.id, v_session.training_slot_id, v_session.scheduled_for, v_session.started_at, v_session.completed_at;
end;
$$;

revoke all on function public.snapshot_training_session_exercise_original() from public, anon, authenticated;
revoke all on function public.start_or_resume_training_session(uuid, date) from public, anon;
-- The existing unaudited selector must be disabled in the same release that
-- changes the UI to call the confirmed RPC below; otherwise it could bypass
-- the immutable event trail.
revoke all on function public.select_training_session_alternative(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.confirm_training_session_substitution(uuid, uuid, text, integer, uuid, boolean) from public, anon;
revoke all on function public.clear_training_slot_exercise_preference(uuid, text) from public, anon;
grant execute on function public.confirm_training_session_substitution(uuid, uuid, text, integer, uuid, boolean) to authenticated;
grant execute on function public.clear_training_slot_exercise_preference(uuid, text) to authenticated;
grant execute on function public.start_or_resume_training_session(uuid, date) to authenticated;

commit;

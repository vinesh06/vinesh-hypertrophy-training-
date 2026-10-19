-- APPLIED FORWARD MIGRATION — DO NOT REPLAY.
--
-- Canonical repository record of the V2 new-account provisioning delta applied
-- once to the reviewed hosted production target on 2026-10-19. This is
-- forward-only and must not be replayed.
--
-- It was applied after 0014 and does not replay or modify 0014. Existing
-- accounts receive no row in this table and remain a strict no-op for
-- provision_pending_v2_program().

begin;

create table public.training_v2_account_provisioning (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'installed')),
  created_at timestamptz not null default now(),
  installed_at timestamptz
);

alter table public.training_v2_account_provisioning enable row level security;
revoke all on table public.training_v2_account_provisioning from public, anon, authenticated;

-- Preserve the existing profile creation behavior, then mark only accounts
-- created after this forward proposal for V2 provisioning.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;

  insert into public.training_v2_account_provisioning (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

create or replace function public.provision_pending_v2_program()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_status text;
  v_program_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select status
  into v_status
  from public.training_v2_account_provisioning
  where user_id = v_user_id
  for update;

  if not found then
    return null;
  end if;

  if v_status = 'installed' then
    select id
    into v_program_id
    from public.training_programs
    where user_id = v_user_id
      and name = 'Vinesh Hypertrophy Training V2'
      and is_active;
    if v_program_id is null then
      raise exception 'V2 provisioning state is inconsistent; existing programmes were not changed';
    end if;
    return v_program_id;
  end if;

  -- 0014 owns V2 definition, its account-scoped advisory lock, idempotency,
  -- and the refusal to replace a conflicting active rebuilt programme.
  v_program_id := public.install_vinesh_hypertrophy_v2_program();

  update public.training_v2_account_provisioning
  set status = 'installed', installed_at = coalesce(installed_at, now())
  where user_id = v_user_id;

  return v_program_id;
end;
$$;

revoke all on function public.provision_pending_v2_program() from public, anon;
grant execute on function public.provision_pending_v2_program() to authenticated;

-- The application may need to suppress the legacy installer while rollout is
-- disabled. Keep the marker table private: this authenticated, caller-scoped
-- boolean is the only read surface required by the server-rendered UI.
create or replace function public.is_v2_account_provisioning_pending()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  return exists (
    select 1
    from public.training_v2_account_provisioning
    where user_id = v_user_id
      and status = 'pending'
  );
end;
$$;

revoke all on function public.is_v2_account_provisioning_pending() from public, anon;
grant execute on function public.is_v2_account_provisioning_pending() to authenticated;

commit;

-- Minimal Supabase-compatible primitives for isolated PostgreSQL validation
-- containers. Match the project's qualified extensions.digest convention.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text not null unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end;
$$;

-- Mirror the production project's direct function grants. The 0010 migration
-- must explicitly revoke anon because REVOKE FROM PUBLIC does not remove it.
alter default privileges for role postgres in schema public
  grant execute on functions to anon, authenticated;

grant usage on schema auth to anon;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to anon;
grant execute on function auth.uid() to authenticated;

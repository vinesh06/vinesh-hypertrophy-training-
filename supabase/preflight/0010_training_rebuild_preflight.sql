-- READ ONLY: run in Supabase SQL Editor before manually applying 0010.
-- This file contains SELECT statements only. Do not combine it with the migration.

-- Required dependency and helper trigger function.
select extname, extversion from pg_extension where extname = 'pgcrypto';
select to_regprocedure('public.set_updated_at()') as set_updated_at;

-- All must be NULL before 0010 is applied.
select name, to_regclass('public.' || name) as existing_relation
from (values
  ('exercise_library'), ('exercise_library_muscles'), ('training_programs'),
  ('training_program_slots'), ('training_slot_exercises'), ('training_sessions'),
  ('training_session_exercises'), ('training_set_logs')
) as expected(name)
order by name;

-- Aggregate-only legacy baseline; do not select athlete rows.
select
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.programs) as programs,
  (select count(*) from public.workout_sessions) as workout_sessions,
  (select count(*) from public.set_logs) as set_logs,
  (select count(*) from public.bodyweight_logs) as bodyweight_logs,
  (select count(*) from public.body_measurement_logs) as body_measurement_logs;

-- Legacy RLS must remain enabled.
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('profiles', 'programs', 'workout_sessions', 'set_logs', 'bodyweight_logs', 'body_measurement_logs')
order by c.relname;

-- Detect direct defaults that 0010 explicitly revokes for its rebuilt RPCs.
select coalesce(grantee.rolname, 'PUBLIC') as grantee, privilege_type
from pg_default_acl defaults
join pg_namespace namespace on namespace.oid = defaults.defaclnamespace
cross join lateral aclexplode(defaults.defaclacl) acl
left join pg_roles grantee on grantee.oid = acl.grantee
where namespace.nspname = 'public' and defaults.defaclobjtype = 'f'
order by grantee, privilege_type;

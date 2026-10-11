-- Supabase projects normally give authenticated clients table privileges, then
-- use RLS for row access. Mirror that arrangement for the disposable harness.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Reproduce the known legacy explicit elevated grant. The unapplied 0011
-- proposal must revoke this privilege rather than relying on PUBLIC revocation.
grant execute on function public.select_training_session_alternative(uuid, uuid) to service_role;

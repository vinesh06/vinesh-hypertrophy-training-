-- Supabase projects normally give authenticated clients table privileges, then
-- use RLS for row access. Mirror that arrangement for the disposable harness.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

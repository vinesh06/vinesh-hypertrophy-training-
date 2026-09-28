-- Defense in depth: a session may only reference a workout day in a program
-- owned by the authenticated user. This closes cross-program ID reference abuse.
drop policy "sessions owned" on public.workout_sessions;
create policy "sessions owned" on public.workout_sessions
  for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.workout_days wd
      join public.programs p on p.id = wd.program_id
      where wd.id = workout_day_id and p.user_id = auth.uid()
    )
  );

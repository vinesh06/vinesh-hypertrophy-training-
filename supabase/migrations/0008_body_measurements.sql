-- Long-term circumference tracking. Bodyweight remains in bodyweight_logs.
create table if not exists public.body_measurement_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  recorded_at timestamptz not null default now(),
  waist numeric(5,2),
  chest numeric(5,2),
  shoulders numeric(5,2),
  arm numeric(5,2),
  thigh numeric(5,2),
  calf numeric(5,2),
  created_at timestamptz not null default now(),
  constraint body_measurement_logs_has_measurement check (
    waist is not null or chest is not null or shoulders is not null
    or arm is not null or thigh is not null or calf is not null
  ),
  constraint body_measurement_logs_values_in_range check (
    (waist is null or waist > 0 and waist < 300)
    and (chest is null or chest > 0 and chest < 300)
    and (shoulders is null or shoulders > 0 and shoulders < 300)
    and (arm is null or arm > 0 and arm < 300)
    and (thigh is null or thigh > 0 and thigh < 300)
    and (calf is null or calf > 0 and calf < 300)
  )
);

create index if not exists body_measurement_logs_user_recorded_at_idx
  on public.body_measurement_logs (user_id, recorded_at desc);

alter table public.body_measurement_logs enable row level security;

drop policy if exists "body measurement logs owned" on public.body_measurement_logs;
create policy "body measurement logs owned" on public.body_measurement_logs
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

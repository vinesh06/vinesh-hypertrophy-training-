-- Athlete profile fields. Bodyweight remains longitudinal data in bodyweight_logs.
alter table public.profiles
  add column if not exists date_of_birth date,
  add column if not exists sex text,
  add column if not exists height_cm numeric(5,1),
  add column if not exists training_experience text,
  add column if not exists primary_goal text,
  add column if not exists training_days_per_week smallint;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_sex_valid') then
    alter table public.profiles add constraint profiles_sex_valid
      check (sex is null or sex in ('male', 'female', 'prefer_not_to_say'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_height_cm_valid') then
    alter table public.profiles add constraint profiles_height_cm_valid
      check (height_cm is null or height_cm between 80 and 272);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_date_of_birth_valid') then
    alter table public.profiles add constraint profiles_date_of_birth_valid
      check (date_of_birth is null or date_of_birth >= date '1900-01-01');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_training_experience_valid') then
    alter table public.profiles add constraint profiles_training_experience_valid
      check (training_experience is null or training_experience in ('beginner', 'intermediate', 'advanced'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_primary_goal_valid') then
    alter table public.profiles add constraint profiles_primary_goal_valid
      check (primary_goal is null or primary_goal in ('hypertrophy', 'strength', 'fat_loss', 'recomposition', 'general_fitness'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_training_days_valid') then
    alter table public.profiles add constraint profiles_training_days_valid
      check (training_days_per_week is null or training_days_per_week between 1 and 7);
  end if;
end;
$$;

create or replace function public.validate_profile_date_of_birth()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.date_of_birth is not null and new.date_of_birth > current_date then
    raise exception 'Date of birth cannot be in the future';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_validate_date_of_birth on public.profiles;
create trigger profiles_validate_date_of_birth
  before insert or update of date_of_birth on public.profiles
  for each row execute function public.validate_profile_date_of_birth();

revoke all on function public.validate_profile_date_of_birth() from public;

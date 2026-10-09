# Supabase database setup

Vinesh Hypertrophy Training uses Supabase Auth, PostgreSQL, RLS, and authenticated RPCs. The browser uses only the project URL and publishable key; it must never receive a service-role key.

## Application environment

Copy the repository template and provide only local values:

```bash
cp .env.example .env.local
```

Required for the web app:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
```

`GROQ_API_KEY` is optional and is used only by the server-side Training Analyst route. The rebuilt-training flags are server-only rollout controls; both must equal exactly `true` before rebuilt application paths activate.

## Auth and security

- Enable the Email provider and email/password signup/login for the intended environment.
- Configure redirect URLs for the deployed origin where required by Supabase Auth.
- The profile trigger creates the profile associated with the authenticated user.
- RLS, not frontend checks, scopes private profiles, programmes, sessions, set logs, bodyweight, measurements, history, and analytics to `auth.uid()`.
- Do not use a service-role key as a browser or application-workaround credential.

## Migrations

The migration source is [`migrations`](migrations). Apply migrations in lexical order only to an environment where they have not already been recorded/applied. Inspect the target schema, take an appropriate backup, and use the approved deployment procedure before production changes.

- `0001`–`0004` create and secure the legacy programme, workout/session engine, and analytics.
- `0005`–`0009` add programme refinements, muscle progress, measurements, and athlete profile fields.
- `0010_training_rebuild_foundation.sql` adds the rebuilt foundation alongside legacy tables. It is forward-only and non-destructive to legacy workout/session/set, profile, and bodyweight data.

`0010` creates canonical exercises and muscle mappings; user-owned rebuilt programmes, slots, and alternatives; session snapshots; and separate warm-up/working-set logs. It also creates authenticated RPCs for programme initialisation, session lifecycle, alternatives, set logging, history, PRs, muscle volume, and completed-session analytics.

Rebuilt public RPCs explicitly deny `anon` execution and grant `authenticated` execution. Internal trigger functions are not application-callable. RLS policies validate ownership through the programme/session relationship.

## Local validation

```bash
npm run validate:training-foundation
npm run test:training-rebuild
npm run validate:training-foundation:postgres
```

The PostgreSQL harness is local-only. It starts a uniquely named disposable PostgreSQL container, runs migrations and SQL assertions, then removes that container. It does not apply SQL to a Supabase project.

## Production rollout note

Migration `0010` may exist in the database before rebuilt UI routes are enabled. The application keeps legacy Workout, History, History detail, and Progress behaviour unless both of these server-only flags equal exactly `true`:

```env
ENABLE_REBUILT_TRAINING=true
ENABLE_REBUILT_TRAINING_ROLLOUT=true
```

Keep the rollout flag unset or `false` for a legacy-preserving deployment. Feature flags do not replace a post-deployment authenticated smoke test.

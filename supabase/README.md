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

## Isolated workout-history verification

Do not use the production project (known ref: `hlneoasqfglaqgdvecyw`) for staging writes. The repository's `.env.local` currently points to that production project; leave it untouched. The local-only `validate:training-foundation:postgres` harness validates SQL in a disposable PostgreSQL container, but it does not provide Supabase Auth or PostgREST. The `scripts/validate-v2-local-supabase-integration.mjs` harness exercises a caller-provided **loopback-only** Supabase Auth/PostgREST stack, creates two synthetic users, checks ownership isolation, and now invokes the actual workout-history loader for a valid completed record and a cross-owner visibility check. It does not yet cover every history edge case against PostgREST; skipped, duplicate, and ordering cases remain covered by local synthetic query tests.

### Required local schema

A fresh local Supabase stack starts with Supabase's Auth schema and roles. To match this application, use a disposable database and apply, in order:

1. `supabase/migrations/0001_*.sql` through `0010_*.sql` in filename order.
2. `supabase/proposals/0011_training_substitution_audit.sql`
3. `supabase/proposals/0012_historical_training_sessions.sql`
4. `supabase/proposals/0014_vinesh_hypertrophy_v2_forward.sql`
5. `supabase/proposals/0015_v2_new_account_provisioning.sql`
6. `supabase/proposals/0016_training_session_exercise_skips.sql`

Do not apply proposal 0013; it is the historical source for the forward-only 0014 delta. Proposals 0014 and 0015 are marked as already applied to the hosted target and must never be replayed there. Applying them here is only for a fresh, isolated local database. Proposal 0016 supplies the `skipped_at` and `skipped_reason` columns used by the current query. No production migration ledger or project is involved in this local procedure.

### Start an isolated local stack

The Supabase CLI is not currently installed in this environment; Docker and `psql` are present. Install it separately using Supabase's official instructions (for Homebrew: `brew install supabase/tap/supabase`) if you want to run the steps below. Do not add it to this application's dependencies just for verification.

Create a temporary project containing only a copy of the safe local config. Do not copy `.env.local`, `.branches`, or `.temp`:

```bash
REPO=/Users/vineshvijayakumar/Documents/GitHub/vinesh-hypertrophy-training-
STAGE_ROOT="$(mktemp -d /private/tmp/vinesh-history-stage.XXXXXX)"
mkdir -p "$STAGE_ROOT/supabase/migrations"
cp "$REPO/supabase/config.toml" "$STAGE_ROOT/supabase/config.toml"
```

Edit only the temporary `config.toml`: give it a distinct `project_id`, unused API/database/Studio/SMTP ports (the API port must not be 54321 because the integration harness rejects that shared default), and disable seeding. The repository config names `./seed.sql`, but that file is absent; no seed data is needed because the integration script creates synthetic users and records. Keep signup enabled and email confirmation disabled for this local-only test stack.

Start only this temporary project:

```bash
supabase start --workdir "$STAGE_ROOT"
```

Do not run `supabase link`, `supabase db push`, `supabase db reset --linked`, or any command with a hosted project reference. Verify the local API URL is loopback and the database/API ports are the temporary values before proceeding.

Load the local database URL from the local CLI status output without printing it, then apply the SQL files once to this fresh database:

```bash
status_env="$(supabase status --workdir "$STAGE_ROOT" -o env)"
DB_URL="$(printf '%s\\n' "$status_env" | sed -n 's/^DB_URL=//p' | head -n 1 | sed 's/^"//; s/"$//')"
unset status_env
test -n "$DB_URL" || { echo "Local DB_URL was not found"; exit 1; }
for migration in "$REPO"/supabase/migrations/000[1-9]_*.sql "$REPO"/supabase/migrations/0010_*.sql; do
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$migration"
done
for proposal in \
  "$REPO"/supabase/proposals/0011_training_substitution_audit.sql \
  "$REPO"/supabase/proposals/0012_historical_training_sessions.sql \
  "$REPO"/supabase/proposals/0014_vinesh_hypertrophy_v2_forward.sql \
  "$REPO"/supabase/proposals/0015_v2_new_account_provisioning.sql \
  "$REPO"/supabase/proposals/0016_training_session_exercise_skips.sql; do
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$proposal"
done
unset DB_URL
```

This deliberately uses direct `psql` against the local stack rather than linking or pushing migrations. If any SQL fails, stop and preserve the error; do not continue with later files.

### Auth, PostgREST, and RLS test

Obtain only the local API URL and local publishable/anon key from `supabase status --workdir "$STAGE_ROOT" -o env`; keep the status output and key private. Never use the local `SECRET_KEY` or `SERVICE_ROLE_KEY` for application requests. Export them as:

```bash
export LOCAL_SUPABASE_URL='<loopback API URL from local status>'
export LOCAL_SUPABASE_PUBLISHABLE_KEY='<local publishable/anon key from local status>'
node "$REPO/scripts/validate-v2-local-supabase-integration.mjs"
unset LOCAL_SUPABASE_URL LOCAL_SUPABASE_PUBLISHABLE_KEY
```

The script itself rejects non-loopback URLs and the shared API port, creates two random `@local.test` Auth accounts, and checks owner visibility, cross-user denial, authenticated RPC behavior, and the actual `loadPreviousPerformanceForTrainingSlot` result for the completed synthetic workout. Its synthetic rows remain only in the disposable local stack; stop and discard that stack after validation. This integration case does not replace the mock-client regression tests in `scripts/training-rebuild.test.mjs`, which cover other slot, skip, duplicate, and ordering cases.

For UI-only rehearsal, the existing `/v2-mock-workout` route uses in-memory fixtures and does not test Auth, RLS, or PostgREST. Do not run the normal app against the repository's production `.env.local` for this test. A live authenticated UI check requires a clean local app environment pointed at the local stack.

When finished, stop the temporary stack with `supabase stop --workdir "$STAGE_ROOT"`. Keep the temporary directory until logs and results have been reviewed; remove only that exact `/private/tmp/vinesh-history-stage.*` directory when you are certain it contains only this disposable test setup.

Official references: [Supabase local development](https://supabase.com/docs/guides/local-development), [CLI configuration](https://supabase.com/docs/guides/local-development/cli/config), and [database seeding](https://supabase.com/docs/guides/local-development/seeding-your-database).

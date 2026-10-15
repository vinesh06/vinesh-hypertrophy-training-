# Vinesh Hypertrophy Training

Vinesh Hypertrophy Training is a mobile-first personal training log for a long-term Men's Physique hypertrophy project. It prioritises quick in-gym logging of load, reps, RIR, rest, and prior performance while preserving a useful record of workouts, bodyweight, measurements, and training progress.

## Current product state

- Email/password authentication, protected `/app/*` routes, and user-scoped Supabase data are live.
- The legacy programme, workout logging, History, Progress, bodyweight, measurements, muscle tracking, and Training Analyst remain the active production experience.
- `0010_training_rebuild_foundation.sql` added a separate, non-destructive rebuilt training foundation. It preserves legacy records; it does not migrate, copy, or delete them.
- Rebuilt Workout, History, History detail, and Progress behaviour are deliberately gated. They activate only when both server-side variables are exactly `"true"`:

  ```env
  ENABLE_REBUILT_TRAINING=true
  ENABLE_REBUILT_TRAINING_ROLLOUT=true
  ```

  If the rollout variable is unset, empty, or any value other than `true`, legacy behaviour remains active even if the original flag is `true`.
- The latest known deployed commit is `21a7fb6`; its Vercel deployment was reported Ready. Production environment-variable values have not been independently verified. A Ready deployment does not prove every live page works.

## Intended rebuilt programme

The intended rebuilt split has four training days:

| Day | Session |
| --- | --- |
| Monday | Upper A |
| Tuesday | Lower A + Abs |
| Wednesday | Rest |
| Thursday | Upper B |
| Friday | Rest |
| Saturday | Lower B + Arms + Forearms |
| Sunday | Rest |

The current live application has been reported to show five training days. Source inspection explains why that report is plausible: while the rollout gate is off, `/app/workout` reads the legacy `programs`/`workout_days` path, whose bootstrap seed contains Monday Upper A, Tuesday Lower A, Thursday Push, Friday Pull, and Saturday Lower B. The rebuilt four-day seed exists in `0010`, but it is selected only after both rollout flags are enabled. The remaining production investigation is to verify the authenticated user's persisted legacy programme and the runtime feature-flag values without changing either; this repository does not claim the production UI already renders the intended four-day split.

## Stack and architecture

- Next.js 16 App Router, React 19, TypeScript, and Tailwind CSS.
- Supabase Auth, PostgreSQL, SSR clients, Row Level Security (RLS), and authenticated RPCs.
- Groq Training Analyst through a server-only API route; it receives bounded, user-scoped context rather than direct database access.

The legacy system stores programme exercises directly against workout days. The rebuilt foundation separates canonical exercises, programme slots, permitted alternatives, actual session exercises, and warm-up versus working-set logs. History and PRs in the rebuilt system belong to the exercise actually performed, while the prescribed slot remains available as context.

`0010_training_rebuild_foundation.sql` creates these rebuilt tables:

- `exercise_library` and `exercise_library_muscles`
- `training_programs`, `training_program_slots`, and `training_slot_exercises`
- `training_sessions`, `training_session_exercises`, and `training_set_logs`

Historical rebuilt sessions recorded through the approved `0012` artifact use
`occurred_on` as their actual workout date, while `completed_at` remains the
audit timestamp and `scheduled_for` remains the fallback for pre-historical
live rows. Rebuilt dashboard completion, history, Analyst chronology, muscle
volume, progress counts, and calendar completion all use the
`coalesce(occurred_on, scheduled_for)` date exposed by the authenticated
`training_completed_sessions` RPC. This prevents a past workout saved today
from being counted as a completion today or shown as missed on its actual date.

RLS protects user-owned programme/session data. The catalogue is readable by authenticated users. Rebuilt RPCs validate ownership and are callable by `authenticated`, not `anon`; internal trigger functions are not directly granted to application roles.

## Local setup

Prerequisites: Node.js/npm, a Supabase project for ordinary app use, and Docker Desktop only for the disposable PostgreSQL validation harness.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set only the values required by your local environment in `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
GROQ_API_KEY=
GROQ_MODEL=openai/gpt-oss-20b
ENABLE_REBUILT_TRAINING=false
ENABLE_REBUILT_TRAINING_ROLLOUT=false
```

`GROQ_API_KEY` is optional and server-only. Never commit `.env.local`, a service-role key, access token, or any secret. Public Supabase URL and publishable-key variables are intentionally browser-visible; authorization remains enforced by Supabase RLS.

## Database migrations

Migrations live in [`supabase/migrations`](supabase/migrations) and must be applied in filename order to a compatible environment. The production project has migrations `0001` through `0010` applied; do not rerun an already-applied migration blindly.

- `0001`–`0004`: legacy foundation, ownership hardening, workout RPCs, and history/progress analytics.
- `0005`–`0009`: programme refinements, muscle tracking, measurements, and athlete profile fields.
- `0010_training_rebuild_foundation.sql`: the forward-only rebuilt training foundation described above.

See [supabase/README.md](supabase/README.md) for migration and security details.

## Validation

The read-only coaching foundation at `/app/analyst` provides exercise-specific next-session targets and equipment alternatives. It is linked from the Dashboard and an active rebuilt workout. Expanded Groq conversation and persistent substitution/preferences await explicit approval; see [Training Analyst architecture and schema proposal](docs/engineering/TRAINING-ANALYST.md). Existing training records and the current Groq review are unchanged.

```bash
npm run validate:training-foundation
npm run test:training-rebuild
npm run validate:training-foundation:postgres
npm run lint
npm run build
git diff --check
```

`validate:training-foundation:postgres` starts a uniquely named disposable PostgreSQL container and removes that container through its cleanup trap. It does not connect to production.

## Deployment and rollout

The production branch is `main`. Deploy through the repository's normal Vercel Git integration; do not put secrets in source control or client-visible variables.

1. Deploy with `ENABLE_REBUILT_TRAINING_ROLLOUT` unset or `false` to preserve legacy routes.
2. Verify legacy Workout, History, Progress, Profile, and authentication after deployment.
3. Only after an authenticated smoke test and explicit approval, set both server-only rebuilt-training flags to exactly `true` and deploy/redeploy according to the host's environment-variable semantics.
4. Validate rebuilt session start/resume, alternatives, warm-up and working-set persistence, completion, history, PRs, and muscle-volume analytics.

No deployment or feature enablement should be inferred from a successful build alone.

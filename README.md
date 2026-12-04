# Vinesh Hypertrophy Training

Vinesh Hypertrophy Training is a mobile-first personal training log for a long-term Men's Physique hypertrophy project. It prioritises quick in-gym logging of load, reps, RIR, rest, and prior performance while preserving a useful record of workouts, bodyweight, measurements, and training progress.

## Current product state

- Email/password authentication, protected `/app/*` routes, and user-scoped Supabase data are live.
- The legacy programme and its historical records remain available while the dual rebuilt rollout is disabled. The V2 release uses a separate rebuilt programme and never migrates or overwrites legacy programme data.
- `0010_training_rebuild_foundation.sql` added a separate, non-destructive rebuilt training foundation. It preserves legacy records; it does not migrate, copy, or delete them.
- Rebuilt Workout, History, History detail, and Progress behaviour are deliberately gated. They activate only when both server-side variables are exactly `"true"`:

  ```env
  ENABLE_REBUILT_TRAINING=true
  ENABLE_REBUILT_TRAINING_ROLLOUT=true
  ```

  If the rollout variable is unset, empty, or any value other than `true`, legacy behaviour remains active even if the original flag is `true`.
- The reviewed V2 new-account provisioning proposal marks accounts created after it is applied as pending, then installs V2 through an authenticated server-gated path on their first `/app` visit. It never invokes the legacy bootstrap RPC. With either rollout flag disabled, provisioning is deferred without creating a legacy programme.
- Skip Exercise (`0016_training_session_exercise_skips.sql`) lets an active, unlogged exercise be explicitly skipped (with an optional reason) instead of saving fake `0 kg × 0 reps` sets; it creates no set log, volume, PR, or progression exposure, and a session can only complete once every exercise is logged or skipped.
- `git log` at the time of this edit shows `b3d8cfa61129f33ee634b84cc48068a324e490d8` ("fix: correct workout history and progression guidance") as the latest local commit; its Vercel deployment status was not independently re-checked here. A Ready deployment does not prove every live page works, and production environment-variable values have not been independently verified.

## Approved V2 programme

The approved V2 split has five training days:

| Day | Session |
| --- | --- |
| Monday | Upper A |
| Tuesday | Lower A |
| Wednesday | Rest |
| Thursday | Upper B |
| Friday | Lower B |
| Saturday | Specialization |
| Sunday | Rest |

For local UI-only rehearsal, `/v2-mock-workout` renders the existing rebuilt workout engine with canonical V2 data held only in page memory. It never imports a Supabase client or the live workout adapter. The route is unavailable unless it is explicitly enabled for the local dev process:

```bash
V2_MOCK_WORKOUT=1 npm run dev
```

Open `http://localhost:3000/v2-mock-workout`, choose a weekday, and start a mock session. Reloading the browser or selecting **Reset all mock state** discards all mock data; this route does not test Supabase RPC, RLS, triggers, or hosted history.

The canonical hosted V2 forward migration is `0014_vinesh_hypertrophy_v2_forward.sql`. It was applied once to the reviewed hosted target without backfilling historical migration-ledger entries; do not replay it. `0013_vinesh_hypertrophy_v2.sql` is retained as the historical proposal/fixture from which the forward delta was derived. A legacy or other rebuilt programme must never be treated as V2 merely because it is active.

## V3 — 12-Week Physique Lean Bulk (proposed, not applied)

`supabase/proposals/0017_vinesh_hypertrophy_v3_12week_program.sql` is a **proposal only** for a new, separately-named five-day body-part split (Chest+Triceps / Back+Biceps / Legs+Arm Finisher / Shoulders+Arms / Upper Width+Chest, Monday–Friday) aimed at men's physique hypertrophy with an explicit 12-week calibration/progression/deload cycle. It has not been applied to the hosted project. See [docs/engineering/V3-ROLLOUT-RUNBOOK.md](docs/engineering/V3-ROLLOUT-RUNBOOK.md) for the required backup steps, post-migration verification checklist, and cutover order before it ever is.

- V3 has its own rollout flag, `ENABLE_V3_TRAINING_ROLLOUT`, independent of `ENABLE_REBUILT_TRAINING_ROLLOUT` — a V2 rollback and a V3 rollout are never coupled to the same switch.
- The progression engine (`src/lib/training-coach.mjs`) now implements the full eight-rule double-progression contract this program needs: exact RIR-range matching (already V2's canonical behaviour, unlike the legacy ±1-RIR-tolerance engine), load increases on a too-easy top set, a rebuild/10%-reduction path for reps below the bottom of the range, a three-session "stalled" flag distinct from the existing sharper decline signal, 2+ week recalibration, and a bodyweight exercise now suggests adding external load or a weighted variant instead of dead-ending on "maintain".
- The 12-week calibration/progression/deload cycle (`src/lib/training-programme-cycle.mjs`) is computed purely from the programme's `start_date` in Malaysia local time (`Asia/Kuala_Lumpur`), never UTC, with an explicit "restart from week N" override (`set_training_programme_cycle_restart`) for when the calendar and the actual training cycle drift apart. A deload week is excluded from progression history, so the week after a deload compares against the last normal training week.
- A new, display-only `superset_group` column on `training_slot_exercises`/`training_session_exercises` groups exercises like a curl + pushdown superset without changing ownership, RLS, or any write path.
- `suggestSubstitutes` in `training-coach.mjs` still excludes weighted pull-ups and seated calf raise from its ad-hoc "suggest an alternative" list; V3 does not rely on that path for its own bodyweight-pull-up/lat-pulldown or standing-calf-raise choices, so there is no conflict.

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
ENABLE_V3_TRAINING_ROLLOUT=false
```

`GROQ_API_KEY` is optional and server-only. Never commit `.env.local`, a service-role key, access token, or any secret. Public Supabase URL and publishable-key variables are intentionally browser-visible; authorization remains enforced by Supabase RLS.

## Database migrations

Migrations live in [`supabase/migrations`](supabase/migrations) and must be applied in filename order to a compatible environment. The hosted project has pre-existing schema evidence for the `0001`–`0012` foundations but no reconstructed historical ledger; do not replay or backfill those versions. `0014_vinesh_hypertrophy_v2_forward.sql` is the reviewed, already-applied V2 forward delta and must not be replayed blindly.

- `0001`–`0004`: legacy foundation, ownership hardening, workout RPCs, and history/progress analytics.
- `0005`–`0009`: programme refinements, muscle tracking, measurements, and athlete profile fields.
- `0010_training_rebuild_foundation.sql`: the forward-only rebuilt training foundation described above.

Reviewed but not auto-applied forward changes live in [`supabase/proposals`](supabase/proposals), not the ordered migrations sequence — applying one is always a separate, explicit, backed-up operation. `0014` (V2 forward delta) and `0015` (new-account provisioning) are applied; `0016` (skip exercise) is applied per the release log but its own file header still says proposal-only — do not replay it; `0017` (V3 programme) is drafted and **not applied**.

See [supabase/README.md](supabase/README.md) for migration and security details.

## Validation

The read-only coaching foundation at `/app/analyst` provides exercise-specific next-session targets and equipment alternatives. It is linked from the Dashboard and an active rebuilt workout. Expanded Groq conversation and persistent substitution/preferences await explicit approval; see [Training Analyst architecture and schema proposal](docs/engineering/TRAINING-ANALYST.md). Existing training records and the current Groq review are unchanged.

```bash
npm run validate:training-foundation
npm run test:training-rebuild
npm run validate:v2-programme
node scripts/validate-v2-preview-sql-contract.mjs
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

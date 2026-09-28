# VINESH HYPERTROPHY

A mobile-first hypertrophy training system for following a structured 12-week program, logging working sets quickly, tracking RIR and progressive overload, and reviewing training history, bodyweight, volume, records, and estimated strength trends.

## Stack

- Next.js 16, React 19, TypeScript, Tailwind CSS
- Supabase Auth, PostgreSQL, Row Level Security, and RPCs
- Groq-backed Training Analyst, called only from a server-side route

## Features

- Email/password authentication with protected application routes and persisted SSR sessions.
- An idempotent 12-week Vinesh Hypertrophy program installer with rest days, supersets, intensity techniques, and exercise-specific progression increments.
- Start/resume workout sessions, duplicate-safe set logging, editing, previous-performance comparison, rest timers, and completion summaries.
- Workout history, exercise history, bodyweight tracking, estimated 1RM trends, external-load volume, and personal records.
- Data-backed progression and consistency insights. The optional Training Analyst receives only authenticated, user-scoped aggregates; it never has direct database access.

## Local setup

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set these variables in `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
GROQ_API_KEY=
GROQ_MODEL=openai/gpt-oss-20b
```

`GROQ_API_KEY` is optional. When absent, the Training Analyst accurately reports that it is not configured. Never expose it through a `NEXT_PUBLIC_*` variable.

## Supabase setup

1. Create a Supabase project and add its URL and publishable key to `.env.local`.
2. In **Authentication → Providers → Email**, enable Email/password signup and password login. For this development V1 flow, disable **Confirm Email** so signup receives an immediate session.
3. Apply the SQL migrations in lexical order from [`supabase/migrations`](supabase/migrations):
   - `0001_hypertrophy_foundation.sql`
   - `0002_session_program_ownership.sql`
   - `0003_workout_engine.sql`
   - `0004_history_progress_analytics.sql`
4. Sign up or sign in. The authenticated bootstrap RPC installs the program exactly once for each user.

All private user data is protected by Row Level Security. Do not use a service-role key in this app or place one in a browser-visible environment variable.

## Verification

```bash
npm run lint
npm run build -- --webpack
git diff --check
```

## Deployment

Deploy to a standard Next.js host such as Vercel. Configure the same environment variables in the host’s server environment. `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are designed for browser use; `GROQ_API_KEY` must remain server-only. Ensure the deployed origin is configured in Supabase Auth if the project’s redirect settings require it.

# Supabase setup

1. Create a Supabase project and enable Email auth in **Authentication → Providers**.
2. Copy `.env.example` to `.env.local` and add the project URL and publishable key.
3. Apply every migration in the migrations directory in filename order using the Supabase SQL editor or CLI.
4. After first sign-in, call `supabase.rpc("bootstrap_hypertrophy_program")`. It safely creates the signed-in user's 12-week program exactly once.

Phase 3 adds no environment variables. Its third migration provides the authenticated session start/resume and previous-performance queries used by the workout screen.

Phase 4 adds migration 0004_history_progress_analytics.sql. It adds indexes plus authenticated, security-invoker analytics functions for strength trends, weekly volume, records, and exercise history. Apply it after migrations 0001–0003.

Every private table is protected by Row Level Security. The exercise catalog is read-only to authenticated users. Never put a service-role key in a `NEXT_PUBLIC_*` environment variable.

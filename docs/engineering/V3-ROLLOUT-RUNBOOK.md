# V3 — 12-Week Physique Lean Bulk: rollout runbook

Covers `supabase/proposals/0017_vinesh_hypertrophy_v3_12week_program.sql`.
See "Current state" immediately below for where this actually stands today;
the rest of this runbook is the step-by-step procedure (apply, install,
rollback) and still applies as-is to any account that hasn't gone through it
yet — follow it in order, and never skip the backup step, unlike the
accepted gap on migration 0016.

## Current state

- `0017` is **applied** to the hosted project (`hlneoasqfglaqgdvecyw`).
- V3 is the **active** programme for the owner account (Vinesh12 /
  stephenvinesh121@gmail.com); V2 survives deactivated, not deleted.
- That account's schedule is **Mon/Tue/Wed/Fri/Sat** (Thu and Sun rest), not
  the installer's Mon-Fri default — Day 4 (Shoulders + Arms) is on Friday
  and Day 5 (Upper — Width + Chest) is on Saturday. Days 1-3 are unchanged.
  Applied via `scripts/move-v3-days-fri-sat.sql`.
- **`0017`'s installer still hardcodes Mon-Fri** (`install_vinesh_hypertrophy_v3_program()`
  inserts Day 4 at weekday 4 / Day 5 at weekday 5) — this was intentionally
  **not** edited (0017 is a one-time-applied migration; changing it now
  would not affect the already-applied copy on the hosted project, and
  editing an applied migration file is its own separate risk). A **fresh**
  V3 install for any other account gets the Mon-Fri default and needs
  `scripts/move-v3-days-fri-sat.sql` run afterward to match the Mon/Tue/Wed/Fri/Sat
  schedule, the same way the owner account got it.
- To roll back to the Mon/Tue/Wed/Thu/Fri default first, use
  `scripts/rollback-move-v3-days-fri-sat.sql`, then to roll back to V2
  entirely, use `scripts/rollback-v3-installer-vinesh12.sql` (flips
  `is_active` both ways; nothing is dropped either way). Order matters: undo
  the schedule move before (or regardless of) undoing the V2/V3 switch —
  they're independent of each other, but rolling back V2/V3 first just
  leaves the Fri/Sat schedule sitting unused on the now-inactive V3 row,
  which is harmless but confusing to find later.
- `ENABLE_V3_TRAINING_ROLLOUT` has been **removed** — it never gated
  anything (`isV3RolloutEnabled()` had zero callers). V3 is detected purely
  from `training_programs.is_active`, via the shared `loadActiveRebuiltProgramme`
  resolver every rebuilt screen calls.

## Deployment order (read this first)

**The frontend code is safe to deploy before OR after 0017 is applied** —
`loadSlotAlternatives` and `loadRebuiltSession` (used by every rebuilt
session load, V2 included, not just V3) try selecting the new
`superset_group` column and transparently fall back to a select without it
if that column doesn't exist yet (Postgres error `42703`, undefined column).
A missing `cycle_restart_date`/`cycle_restart_week` on `training_programs` is
tolerated the same way inside `loadV3RebuiltProgram`. Confirmed by
`npm run test:training-rebuild` ("deployment safety: a missing
superset_group column... falls back gracefully"). So code deploy order is
not the constraint — the constraint is simpler and purely sequential below:

1. **Smoke test 0016** (section 1) — on the current production V2 app, as it
   is today, before touching anything else.
2. **Backup** (section 2).
3. **Run the read-only verification SQL** (section 3) against production.
4. **Apply 0017** (section 4) — only once 1–3 all pass.
5. **Deploy this code** (section 5) — can happen before step 4 too, per the
   tolerance note above, but doing it after keeps the mental model simple:
   nothing V3-shaped is live until 0017 exists.
6. **Run the V3 installer manually via SQL** (section 6) — only after 0017 is
   applied, since `install_vinesh_hypertrophy_v3_program()` does not exist
   before then. There is no UI button for this; see section 6.

**Finish or explicitly abandon any in-progress V2 session before calling
`install_vinesh_hypertrophy_v3_program()`** (step 6.1, not the 0017 apply
itself — applying 0017's schema/functions never touches any session row).
This is enforced by the installer itself, which raises an exception and
changes nothing if an open session exists — see "Open-session guard" under
section 6 for exactly what it checks and why.

## 1. Manual smoke test — migration 0016 (skip exercise), first

This is still the **pending** test from the existing incident log, and it
exercises the same session RPC surface (`save_training_set_log`,
`complete_training_session`, skip) that V3 will also run through. Do this
on the current live V2 programme, before anything else in this runbook:

1. Refresh the production app and sign in.
2. Start or resume today's eligible workout.
3. Log ordinary working sets for at least one exercise normally; confirm they
   save and display correctly.
4. Pick a **different, unlogged** exercise in the same session and tap
   **Skip exercise**. Optionally enter a reason. Confirm it immediately shows
   as "Skipped" with no set rows created.
5. Attempt to log a set on that same skipped exercise — confirm the app
   blocks it (or, if you bypass the UI, the RPC rejects it) until the skip is
   undone.
6. Tap **Undo skip** on that exercise, confirm it returns to "Not started",
   then log its sets normally.
7. Complete every remaining exercise, then tap **Finish workout** — confirm
   completion only succeeds once every exercise is either logged or
   explicitly skipped.
8. Open **History** for this session and confirm the skipped exercise shows
   its skipped state (and reason, if entered) and contributes no working
   sets, volume, or PR data.
9. Attempt to skip an exercise that already has a logged set — confirm it is
   rejected by design ("Exercise cannot be skipped after sets have been
   logged").

Record the result (pass/fail per step) before proceeding to section 2.

## 2. Backup

Do both. The snapshot protects the whole database; the `pg_dump` gives a fast,
targeted restore path for just the tables this change touches.

1. **Supabase dashboard snapshot** — Project `hlneoasqfglaqgdvecyw` ("GYM") →
   Database → Backups → take a manual on-demand backup. Confirm it finishes
   and note its timestamp before proceeding.
2. **Targeted `pg_dump` of the eight affected tables**, run from a machine
   with the project's connection string (never paste the password into chat
   or a committed file):

   ```bash
   pg_dump "$SUPABASE_DB_URL" \
     --no-owner --no-privileges \
     -t public.training_programs \
     -t public.training_program_slots \
     -t public.training_slot_exercises \
     -t public.training_sessions \
     -t public.training_session_exercises \
     -t public.training_set_logs \
     -t public.exercise_library \
     -t public.exercise_library_muscles \
     -f v3-pre-migration-backup-$(date +%Y%m%d-%H%M).sql
   ```

   Keep this file outside the repo (it is account data). Verify it is
   non-empty and contains `COPY` statements for each table before continuing.

Do not proceed to section 3 without both artifacts in hand.

## 3. Run the read-only verification SQL

Paste `scripts/verify-production-before-0017.sql` into the Supabase SQL
editor on the production project and run it. It is SELECT-only — it cannot
change anything. Read every result against that file's own "expected" notes.
Its final comment block summarizes what "ready to apply 0017" looks like.

Also confirm:
- The hosted project currently has 0010 + 0014 + 0015 (+0016) applied, per
  the Obsidian release log.
- The Supabase MCP connector or direct `psql`/SQL-editor access actually
  works — the MCP connector was failing with `password authentication
  failed` as of the last audit.
- No other uncommitted/unreviewed SQL is pending against this project.
- Read `0017_vinesh_hypertrophy_v3_12week_program.sql` end to end yourself
  once more immediately before applying it — the verification script and
  this runbook's checklist are a floor, not a substitute for your own review.

Do not proceed to section 4 unless every check in the verification SQL
matches its expected result.

## 4. Apply 0017 (only after sections 1–3 all pass)

Apply `0017_vinesh_hypertrophy_v3_12week_program.sql` through your normal
project-scoped migration workflow (Supabase SQL editor or CLI against the
linked project) — the same controlled path used for 0014/0015/0016. It is
wrapped in its own `begin`/`commit`, so it either fully applies or fully rolls
back on error; it does not need to be run inside an additional transaction.

**Do not call `install_vinesh_hypertrophy_v3_program()` for your account yet**
— applying the proposal only creates the function and catalogue rows. Running
the installer is the separate, deliberate step that deactivates whatever
programme (V2) is currently active for your account and installs V3. Do that
only when you are ready to start training on it (section 6).

**`start_date` is hard-coded to `2026-12-07`** inside the installer. If you
install after that date, either edit that literal in the file to the actual
first Monday before applying, or leave it as-is and immediately call
`select * from set_training_programme_cycle_restart(<the returned programme
id>, 1);` right after installing — that re-anchors week counting to today
without needing another migration.

### Post-migration verification checklist

Run each check; all should pass before calling the migration done.

- [ ] `select count(*) from exercise_library where slug in ('flat-barbell-bench-press','barbell-row','t-bar-row','ab-wheel-rollout','leg-press','bodyweight-dip','close-grip-push-up');` returns `7`.
- [ ] `select count(*) from exercise_library_muscles where exercise_id in (select id from exercise_library where slug in ('flat-barbell-bench-press','barbell-row','t-bar-row','ab-wheel-rollout','leg-press','bodyweight-dip','close-grip-push-up'));` returns at least one row per new exercise.
- [ ] `select column_name from information_schema.columns where table_name = 'training_slot_exercises' and column_name = 'superset_group';` returns a row (and the same query against `training_session_exercises`).
- [ ] `select column_name from information_schema.columns where table_name = 'training_programs' and column_name in ('cycle_restart_date','cycle_restart_week');` returns both rows.
- [ ] `select proname from pg_proc where proname in ('install_vinesh_hypertrophy_v3_program','set_training_programme_cycle_restart','v3_uniform_prescription');` returns all three.
- [ ] Confirm **no existing rows changed**: `training_programs`, `training_sessions`, `training_set_logs` row counts match what they were immediately before the migration (compare against the pre-migration `pg_dump`'s row counts, or a `select count(*)` you captured right before applying).
- [ ] Confirm the V2 programme row is still present and still has `is_active = true` for your account (the installer has not been run yet, so nothing should have changed it): `select name, is_active from training_programs where user_id = auth.uid();`
- [ ] Confirm grants: `select routine_name, grantee, privilege_type from information_schema.role_routine_grants where routine_name in ('install_vinesh_hypertrophy_v3_program','set_training_programme_cycle_restart') order by routine_name, grantee;` shows `authenticated` with `EXECUTE` and **no row for `anon` or `PUBLIC`**.

If any check fails, stop and restore from the section-2 backup rather than
attempting a partial manual fix.

## 5. Deploy the frontend code

Deploy this branch's code normally (see the PR / Vercel preview). Per the
deployment-order note at the top, this is safe whether it happens before or
after section 4 — but doing it after keeps the mental model simplest.

Run the project's standard validation commands (`npm run test:training-rebuild`,
lint, `tsc --noEmit`, build) and confirm they pass against the deployed
commit before proceeding.

## 6. V3 cutover, once 0017 is applied and verified and the code is deployed

### Open-session guard — read before step 2

**The installer itself now refuses to run if you have an in-progress
(unfinished) session on the currently active programme.** Before changing
anything — before deactivating V2 or inserting any V3 row —
`install_vinesh_hypertrophy_v3_program()` checks for any
`training_sessions` row owned by you with `completed_at is null` whose
programme is still `is_active`, and raises `Finish or abandon your
in-progress workout before installing V3` if one exists. Nothing is
deactivated, inserted, or otherwise modified when this fires — confirmed on
a disposable Postgres container (V2 stays active, no V3 row is created).

This is enforced, not just documented: finish or explicitly abandon any
open session through the ordinary workout UI first, then call the
installer again. The installer never closes or modifies a session itself —
only you, through the workout UI, do that.

Why this matters: the installer only ever flips `training_programs.is_active`;
it never touches `training_sessions`. `start_or_resume_training_session`
(0014) checks `program.is_active`, so once a programme is deactivated you
can no longer *start or resume* against its slots — but
`save_training_set_log`, `set_training_session_exercise_skipped`,
`confirm_training_session_substitution`, and `complete_training_session` do
not check programme `is_active`, so an already-open session left behind
would otherwise remain fully writable, and completing it later would mix
its volume into `training_completed_sessions`/`training_muscle_volume`
alongside V3 data from a programme you're no longer on. This is not a
data-integrity or cross-account risk (RLS/ownership are unaffected) — it's
an analytics-coherence one, and the guard above removes it entirely by
refusing the switch until you've resolved it.

**There is no UI button for this.** `install_vinesh_hypertrophy_v3_program()`
has zero callers anywhere in `src/` (grepped and confirmed) — unlike V2,
which has an "Install V2 five-day programme" button wired to
`.rpc("install_vinesh_hypertrophy_v2_program")`
(`src/components/workout/rebuilt-workout-live-local.tsx`). No equivalent was
ever built for V3. This is a deliberate manual SQL step, run once per
account:

1. Call `install_vinesh_hypertrophy_v3_program()` for your account via the
   Supabase SQL editor — this is the step that actually deactivates V2 and
   activates V3 for that account. See `scripts/run-v3-installer-vinesh12.sql`
   for the exact statement, wrapped in a single transaction that impersonates
   the target account (`set local role authenticated` + transaction-local
   `set_config` on the JWT claims, since the function reads `auth.uid()` and
   running it as the SQL editor's own `postgres` role leaves that `null` and
   raises `Authentication required` — tested on a disposable Postgres
   container both ways). That script's own preview/verification queries
   cover step 2 below; confirm you are ready before running it.
2. Re-check `training_programs` — V2 should now show `is_active = false`
   (still present, not deleted) and the new V3 row `is_active = true` with 5
   slots and 47 `training_slot_exercises` rows, `start_date = 2026-12-07`.
   See `scripts/rollback-v3-installer-vinesh12.sql` to reverse this (flips
   `is_active` back both ways; nothing is dropped) if needed.
3. Do a live browser pass through week 1 (calibration), then revisit this
   runbook before week 3 (first real progression week) and before week 7
   (first deload) to confirm the UI matches what was tested here.

## Rollback

Both the new schema (exercise rows, `superset_group`, `cycle_restart_*`
columns, new functions) and the V3 programme row are additive — nothing is
dropped or overwritten. To roll back after installing V3 for an account:

```sql
update public.training_programs set is_active = false where name = 'V3 – 12-Week Physique Lean Bulk' and user_id = auth.uid();
update public.training_programs set is_active = true where name = 'Vinesh Hypertrophy Training V2' and user_id = auth.uid();
```

No data is lost in either direction. The new library rows, columns, and
functions can be left in place (harmless if unused) or removed in a later,
separate cleanup migration once you're confident they're not needed.

## Weekly schedule

`install_vinesh_hypertrophy_v3_program()` creates the 5 slots at weekdays
1-5 (Mon-Fri):

| Weekday | Slot |
| --- | --- |
| Mon (1) | Day 1 — Chest + Triceps |
| Tue (2) | Day 2 — Back + Biceps |
| Wed (3) | Day 3 — Legs + Arm Finisher |
| Thu (4) | Day 4 — Shoulders + Arms |
| Fri (5) | Day 5 — Upper (Width + Chest) |
| Sat (6) / Sun (0) | Rest |

For the Vinesh12 account, this was changed to a Mon-Wed, Fri-Sat split
(Thursday and Sunday rest) via `scripts/move-v3-days-fri-sat.sql`:

| Weekday | Slot |
| --- | --- |
| Mon (1) | Day 1 — Chest + Triceps |
| Tue (2) | Day 2 — Back + Biceps |
| Wed (3) | Day 3 — Legs + Arm Finisher |
| Thu (4) | Rest |
| Fri (5) | Day 4 — Shoulders + Arms |
| Sat (6) | Day 5 — Upper (Width + Chest) |
| Sun (0) | Rest |

Only Day 4 and Day 5's `weekday` columns change (4→5, 5→6); Day 1-3 and the
two rest days are unaffected, and no exercise, prescription, or history
data is touched. The script is scoped to one account's V3 programme, is
guarded (aborts if an open session exists, or if the slots aren't exactly
in the pre-move state), and moves Day 5 before Day 4 to avoid a transient
collision on `unique (program_id, weekday)`. Tested on a disposable
Postgres container (forward move, re-run guard, rollback, and the
open-session guard all confirmed) before ever running against production.
To reverse it, run `scripts/rollback-move-v3-days-fri-sat.sql` (same
guards, mirrored order: Day 4 before Day 5).

This is purely a `training_program_slots.weekday` change — confirmed safe
against the rest of the codebase:
- `training-programme-cycle.mjs`'s 12-week phase/deload resolution is
  entirely date-based (`start_date` + elapsed days); it has no weekday
  awareness, so moving slots cannot affect week numbering, calibration, or
  deload weeks.
- `resolveScheduledTrainingSlot` (used by the Workout page and the Home
  week strip) is a plain `slots.find(slot => slot.weekday === weekday)`
  with no Mon-Fri or "no Saturday" restriction anywhere.
- The "Record a completed past workout" form lists slots generically, with
  no day-of-week filtering at all.
- The Home week strip's "missed" calculation now also takes the
  programme's `start_date` into account (see below), so a day earlier in
  the displayed week than `start_date` is never shown as missed.

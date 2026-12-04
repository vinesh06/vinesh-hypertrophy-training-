# V3 — 12-Week Physique Lean Bulk: rollout runbook

Covers `supabase/proposals/0017_vinesh_hypertrophy_v3_12week_program.sql`. This
is a **proposal only** — nothing in it has been applied to the hosted project.
Follow this runbook in order before it ever is, and never skip the backup
step, unlike the accepted gap on migration 0016.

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
6. **Set `ENABLE_V3_TRAINING_ROLLOUT=true`** (section 6) — only after 0017 is
   applied, since `install_vinesh_hypertrophy_v3_program()` does not exist
   before then.

**Finish or explicitly abandon any in-progress V2 session before calling
`install_vinesh_hypertrophy_v3_program()`** (step 6.2, not the 0017 apply
itself — applying 0017's schema/functions never touches any session row).
See "Open-session behavior" under section 6 for exactly what does and
doesn't happen if you skip this.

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

### Open-session behavior — read before step 2

**Finish or explicitly abandon any in-progress (unfinished) V2 session
before calling the installer.** What actually happens if you don't:

- The installer only flips `training_programs.is_active`; it never reads or
  writes `training_sessions`. An open V2 session is untouched — it is not
  deleted, closed, or reassigned.
- `start_or_resume_training_session` (0014) explicitly checks
  `program.is_active`, so once V2 is deactivated you can no longer *start or
  resume* a session against a V2 slot through that RPC.
- However, `save_training_set_log`, `set_training_session_exercise_skipped`,
  `confirm_training_session_substitution`, and `complete_training_session`
  check only session ownership and `completed_at is null` — **none of them
  check whether the session's programme is still active.** An already-open
  V2 session therefore remains fully loggable and completable after V2 is
  deactivated, for as long as it stays open, via any path that still has its
  session id (the live page itself won't surface it once V3's slots are
  what `resolveScheduledTrainingSlot` resolves to, but a stale browser
  tab/bookmark to `/app/history/[sessionId]` or similar would still work).
- This is not a data-integrity or cross-account risk — RLS and ownership
  checks are unaffected by programme `is_active`. The real risk is
  analytics coherence: `training_completed_sessions`/`training_muscle_volume`
  scope by `user_id` and date only, not by programme, so if that orphaned
  V2 session gets completed *after* switching to V3, its volume lands in
  the same weekly rollups as V3 data from a programme you're no longer on.

**I have not changed this behavior.** Options, if you want it handled
differently, in increasing order of how invasive they are: (a) leave it —
just follow the pre-check above manually each time; (b) have the installer
raise an exception if an open session exists for the currently-active
programme, forcing resolution first; (c) have the installer close/abandon
it automatically. Tell me which (if any) you want before I implement one.

1. Set `ENABLE_V3_TRAINING_ROLLOUT=true` alongside the existing
   `ENABLE_REBUILT_TRAINING=true` / `ENABLE_REBUILT_TRAINING_ROLLOUT=true` —
   V3 has its own independent flag (`isV3RolloutEnabled()` in
   `src/lib/training-rebuild-rollout.ts`) so V2 can be rolled back without
   touching V3, and vice versa.
2. Call `install_vinesh_hypertrophy_v3_program()` for your account (this is
   the step that actually deactivates V2 and activates V3 for that account —
   confirm you are ready before calling it).
3. Re-check `training_programs` — V2 should now show `is_active = false`
   (still present, not deleted) and the new V3 row `is_active = true` with 5
   slots.
4. Do a live browser pass through week 1 (calibration), then revisit this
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

# Training data notes

## Deterministic rules

Only completed working sets for the same actual exercise count. Full prescribed sets at one load, top-range reps and logged RIR at least the target allow a configured load increase. Missing RIR, incomplete sets or mixed loads block increases. Confirm equipment increments and load conventions, especially dumbbells. Bodyweight pull-ups never become weighted pull-ups. Assistance decreases require a configured step. Three comparable declining sessions and a 20% rep drop warrant review, not a plateau/recovery diagnosis. Warm-ups do not count. Primary/direct and secondary credited muscle sets remain distinct; secondary credit is an estimate.

## Persistent substitutions: production application reported; live E2E remains unverified

0010's `select_training_session_alternative(uuid, uuid)` checks user/session/role ownership and rejects changes after sets are logged. It replaces the session exercise reference, actual exercise, name and prescription. It does not preserve the original selection, reason or preferred alternative. Joining today's mutable programme default cannot establish the original prescription historically. Session/set notes cannot supply an atomic immutable per-exercise audit. This repository has no existing approvals/events abstraction.

The reviewed SQL artifact is [0011_training_substitution_audit.sql](../../supabase/proposals/0011_training_substitution_audit.sql). It remains outside `supabase/migrations/` as the reviewed source record. The project owner reports that it has been applied to production; do not reapply or rename this artifact without separate approval.

The proposal makes this additive change:

- Immutable original option/exercise/name and prescription snapshot on session exercises, populated at creation. Old originals remain unknown; do not invent backfills.
- Append-only substitution events: previous/actual options, reason, one-session scope, expected revision, request ID and timestamp, scoped through the owned session.
- User-owned preferred alternatives for a slot/role, with remove/update support and validation against permitted options. Never change programme defaults.
- Transactional authenticated RPC: validates confirmation bound to the exact operation, session ownership, same-role option, no logged sets, expected revision and unique request ID. Retries return the original result only when selected option, normalized reason, expected revision and preference choice all match; every payload mismatch fails without mutation. Explicit PUBLIC/anon/service-role revokes for the legacy selector and exact authenticated grants for the new RPCs.

It leaves existing rebuilt session rows' `original_*` snapshot fields null instead of fabricating an original choice. New session rows obtain an immutable original snapshot from the default/preferred choice at creation. It adds an append-only event record, a user-owned preference table, and guarded RPCs for confirmation/clearing a preference. It also replaces the rebuilt session-start function so a confirmed preference can be used only for the matching slot/role.

The proposal revokes direct authenticated DML for rebuilt session exercises and set logs, and revokes the current unaudited alternative-selection RPC. The rebuilt workout adapter now calls `confirm_training_session_substitution` only after an athlete supplies a reason and explicitly chooses whether to save a future preference. A failed network/RPC request retains the same UUID retry key; a stale revision requires a refresh. The adapter updates only the actual exercise and its current prescription after the RPC succeeds; the original snapshot remains server-owned.

The proposal and adapter ran in the disposable PostgreSQL 16 harness after migrations `0001–0010`. The harness verified exact function grants, anon denial, trigger-helper privacy, direct-DML denial, original snapshots, confirmation, idempotent retry, duplicate request-ID rejection, stale revisions, reason validation, preference creation/clear, future-session preference selection, working-set logging after revoked direct DML, post-set selection rejection, ownership isolation, and failed-confirmation rollback. It found and corrected one PL/pgSQL ambiguous `id` reference before passing.

Rollback can remove new functions/policies/tables/columns only before meaningful use. Once substitution events or preferences exist, a rollback must export them first; dropping schema cannot preserve those writes.

The project owner reports that 0011 is applied to production. This local working session has not independently reverified the live RPC path; confirmation persistence and saved-preference behavior therefore remain unverified by an authenticated end-to-end test.

## Historical workout migration applied; local UI awaits deployment

`supabase/proposals/0012_historical_training_sessions.sql` is the forward-only schema artifact for atomically recording a completed historical rebuilt workout. The project owner reports that it has been applied to production; it remains in `proposals/` as the reviewed source record and must not be reapplied. It adds nullable `occurred_on` and historical idempotency metadata without backfilling existing sessions, then introduces an authenticated RPC which validates the owned active programme slot, complete exercise payload and set semantics before inserting a completed session and all dependent rows in one transaction. `completed_at` remains the audit timestamp; rebuilt history, weekly summaries and volume queries use `coalesce(occurred_on, scheduled_for)` for chronology. The date must be strictly earlier than the current date in the fixed product training timezone, `Asia/Kuala_Lumpur`; it never trusts a caller or mutable profile field.

The request fingerprint covers the slot, occurrence date and full exercise/set payload. A per-user request-ID advisory lock and the unique request index make identical concurrent retries stable; changed reuse fails before mutation. Historical entries must be strictly earlier than the authoritative current `Asia/Kuala_Lumpur` calendar date, so they cannot contend with the live session workflow for today. Direct browser `INSERT`/`UPDATE`/`DELETE` on rebuilt sessions is revoked from `PUBLIC`, `anon`, and `authenticated` because the current live adapter uses only existing `SECURITY DEFINER` session RPCs. `scripts/postgres-past-workout-proposal-tests.sql` and `scripts/validate-past-workout-proposal-local-postgres.sh` contain executable assertions for atomic creation/rollback, retries, cross-user rejection, live-session isolation, duplicate slot/date rejection, Malaysia-date/future-date checks, occurrence chronology, legacy-table non-mutation, and a deterministic two-connection retry: a dedicated local-only lock holder blocks the exact request-ID advisory lock, both worker connections must be observed waiting on it through `pg_stat_activity`, then the lock is released. The runner accepts only an explicitly opted-in loopback database whose name starts `past_workout_validation_`; before bootstrap it rejects any database containing an `auth` schema or public relation, type, or function, so a partial run cannot be reused. It applies the explicitly pinned 0001–0010 prerequisites plus required proposal 0011 and proposal 0012, and never creates or removes the database. It removes only its own `past_workout_validation_barrier` test table. The complete suite passed once on an isolated native PostgreSQL 16.15 loopback instance.

The local application now includes a rebuilt-gated `/app/workout/history` form and data adapter for `record_completed_training_session`. It loads only the authenticated athlete's active rebuilt programme and alternatives, preserves a request UUID and exact payload for a recoverable retry, and sends no privileged credentials. The route and entry links are unavailable unless both existing rebuilt rollout flags are exactly `true`; no dedicated historical flag has been added. It validates date-only input against a server-rendered Malaysia date for immediate feedback, while the RPC remains authoritative. This local UI has not been deployed or exercised against production.

The rebuilt dashboard now obtains its weekly completed sessions through
`training_completed_sessions`, rather than directly filtering
`training_sessions.scheduled_for`. The RPC returns only the authenticated
user's completed sessions and aliases `coalesce(occurred_on, scheduled_for)`
as its calendar date. That makes dashboard missed/completed status use the
same actual-date rule as rebuilt history, weekly volume, and
progress counts; `completed_at` is never used as the workout's calendar date.

## Rebuilt muscle progress

`/app/muscles` is a rebuilt-only weekly view. It derives available Monday--Sunday buckets from the
authenticated athlete's persisted completed-session chronology, then loads the
selected bucket through `training_muscle_volume`; it does not silently discard
older training behind a fixed recent-week window. That RPC counts only
completed working sets and uses `coalesce(occurred_on, scheduled_for)`;
warm-ups and the completion audit timestamp cannot affect chronological muscle
volume. Primary/direct and secondary credited sets remain separate. No legacy
rows are copied or combined with rebuilt rows.

The rebuilt dashboard similarly treats a completed session as belonging to its
actual calendar date. If that date differs from the persisted slot weekday, it
is displayed as rescheduled rather than completing an unrelated planned slot;
unique session IDs prevent the weekly total from being inflated. Dashboard
external-load volume uses primary mappings only, matching its direct-set
summary. Rebuilt Progress preserves genuine empty results, but presents a safe
unavailable state when its active-programme or analytics reads fail; server
diagnostics name only the failed query in development.

## Home and Progress metrics

With the rebuilt rollout on, Home and Progress read only the rebuilt tables;
the legacy `workout_sessions` cards appear only when the rollout is off.
`loadCompletedTrainingLog` supplies the sessions and
`src/lib/rebuilt-progress-logic.mjs` derives every figure:

- Consistency and streak use the active programme's slots from its
  `start_date`. A planned workout is complete if its slot was finished in the
  same Monday-Sunday week. Today counts only once it is done.
- Records and trends use the active programme only. V2 and V3 logged the same
  dumbbell exercises with different load conventions, so they do not compare.
- A first-ever performance is a baseline, not a personal record.

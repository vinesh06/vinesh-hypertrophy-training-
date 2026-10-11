# Training Analyst

## Implemented read-only Analyst

`/app/analyst` presents deterministic targets, equipment alternatives and weekly evidence using read-only, authenticated queries. The existing authenticated `/api/training-analyst` route now sends a bounded, minimised evidence summary to the existing Groq API only after resolving the server-side Supabase user. The Analyst has no write endpoint and no conversation is stored.

The route derives identity from `auth.getUser()`, reuses the current dual rollout gate and data adapter, and bounds evidence to 24 completed sessions, 24 exercises and 36 logs per exercise. Before Groq receives it, the provider projection removes account, session, option and exercise IDs; it includes no profile data, credentials, cookies, tokens or unbounded database rows. Session/bodyweight reads include explicit ownership conditions plus RLS. No programme initialization occurs. Active-workout links supply a session ID validated against the authenticated account.

Requests accept only a bounded question, optional session/exercise UUID and up to ten equipment labels. Unknown/write-like fields are rejected. The route checks a browser Origin when one is supplied, uses a 25-second timeout, caps request and provider-response size, validates malformed/provider output, rejects unsupported medical/recovery-style claims, and applies a best-effort per-instance limit of five requests per user in five minutes. The limit is not distributed across serverless instances and is not presented as an account-level abuse-control guarantee.

## Deterministic rules

Only completed working sets for the same actual exercise count. Full prescribed sets at one load, top-range reps and logged RIR at least the target allow a configured load increase. Missing RIR, incomplete sets or mixed loads block increases. Confirm equipment increments and load conventions, especially dumbbells. Bodyweight pull-ups never become weighted pull-ups. Assistance decreases require a configured step. Three comparable declining sessions and a 20% rep drop warrant review, not a plateau/recovery diagnosis. Warm-ups do not count. Primary/direct and secondary credited muscle sets remain distinct; secondary credit is an estimate.

## Persistent substitutions: locally validated proposal awaiting production approval

0010's `select_training_session_alternative(uuid, uuid)` checks user/session/role ownership and rejects changes after sets are logged. It replaces the session exercise reference, actual exercise, name and prescription. It does not preserve the original selection, reason or preferred alternative. Joining today's mutable programme default cannot establish the original prescription historically. Session/set notes cannot supply an atomic immutable per-exercise audit. This repository has no existing approvals/events abstraction.

The exact proposed SQL is [0011_training_substitution_audit.sql](../../supabase/proposals/0011_training_substitution_audit.sql). It is intentionally outside `supabase/migrations/` and must not be applied or renamed into that directory without separate approval.

The proposal makes this additive change:

- Immutable original option/exercise/name and prescription snapshot on session exercises, populated at creation. Old originals remain unknown; do not invent backfills.
- Append-only substitution events: previous/actual options, reason, one-session scope, expected revision, request ID and timestamp, scoped through the owned session.
- User-owned preferred alternatives for a slot/role, with remove/update support and validation against permitted options. Never change programme defaults.
- Transactional authenticated RPC: validates confirmation bound to the exact operation, session ownership, same-role option, no logged sets, expected revision and unique request ID. Retries return the original result only when selected option, normalized reason, expected revision and preference choice all match; every payload mismatch fails without mutation. Explicit PUBLIC/anon/service-role revokes for the legacy selector and exact authenticated grants for the new RPCs.

It leaves existing rebuilt session rows' `original_*` snapshot fields null instead of fabricating an original choice. New session rows obtain an immutable original snapshot from the default/preferred choice at creation. It adds an append-only event record, a user-owned preference table, and guarded RPCs for confirmation/clearing a preference. It also replaces the rebuilt session-start function so a confirmed preference can be used only for the matching slot/role.

The proposal revokes direct authenticated DML for rebuilt session exercises and set logs, and revokes the current unaudited alternative-selection RPC. The rebuilt workout adapter now calls `confirm_training_session_substitution` only after an athlete supplies a reason and explicitly chooses whether to save a future preference. A failed network/RPC request retains the same UUID retry key; a stale revision requires a refresh. The adapter updates only the actual exercise and its current prescription after the RPC succeeds; the original snapshot remains server-owned.

The proposal and adapter ran in the disposable PostgreSQL 16 harness after migrations `0001–0010`. The harness verified exact function grants, anon denial, trigger-helper privacy, direct-DML denial, original snapshots, confirmation, idempotent retry, duplicate request-ID rejection, stale revisions, reason validation, preference creation/clear, future-session preference selection, working-set logging after revoked direct DML, post-set selection rejection, ownership isolation, and failed-confirmation rollback. It found and corrected one PL/pgSQL ambiguous `id` reference before passing.

Rollback can remove new functions/policies/tables/columns only before meaningful use. Once substitution events or preferences exist, a rollback must export them first; dropping schema cannot preserve those writes.

Production application of the migration, confirmation persistence, and saved preferences remain blocked pending separate approval. The existing production database is unchanged. Read-only Analyst suggestions cannot start sessions, log sets, complete workouts or save changes.

## Configuration, limits and validation

`GROQ_API_KEY` and `GROQ_MODEL` remain as configured for the existing Groq integration. No new provider, dependency or environment variable is introduced. The new coaching page works independently of AI configuration and does not store conversations in local storage.

Run `npm run validate:training-foundation:postgres`, `npm run test:training-rebuild`, `npm run validate:training-foundation`, `npm run lint`, `npm run build`, and `git diff --check`. `npm run validate:training-rebuild:local` is an optional Auth/PostgREST integration test that refuses any non-local URL and requires a disposable local Supabase instance with the proposal applied. The focused tests mock Supabase reads and Groq responses; they verify ownership filters, payload minimisation, invalid input, provider failure, unsupported output and request limits, but do not make live Groq calls. The PostgreSQL harness executes the proposal only in its uniquely named disposable container and removes it through an EXIT trap.

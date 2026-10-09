import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const foundation = readFileSync(
  resolve(root, "supabase/migrations/0010_training_rebuild_foundation.sql"),
  "utf8",
);
const legacyFoundation = readFileSync(
  resolve(root, "supabase/migrations/0001_hypertrophy_foundation.sql"),
  "utf8",
);

function requireText(text, message) {
  assert.ok(foundation.includes(text), message);
}

function requireOrder(...fragments) {
  let offset = -1;
  for (const fragment of fragments) {
    const nextOffset = foundation.indexOf(fragment);
    assert.ok(nextOffset > offset, `Expected migration ordering: ${fragment}`);
    offset = nextOffset;
  }
}

assert.match(
  legacyFoundation,
  /create extension if not exists pgcrypto;/,
  "0010 relies on pgcrypto from migration 0001 for gen_random_uuid()",
);
assert.match(
  legacyFoundation,
  /create or replace function public\.set_updated_at\(\)/,
  "0010 relies on the updated_at trigger function from migration 0001",
);

requireOrder(
  "create table public.exercise_library",
  "create table public.exercise_library_muscles",
  "create table public.training_programs",
  "create table public.training_program_slots",
  "create table public.training_slot_exercises",
  "create table public.training_sessions",
  "create table public.training_session_exercises",
  "create table public.training_set_logs",
);

for (const table of [
  "exercise_library",
  "exercise_library_muscles",
  "training_programs",
  "training_program_slots",
  "training_slot_exercises",
  "training_sessions",
  "training_session_exercises",
  "training_set_logs",
]) {
  requireText(
    `alter table public.${table} enable row level security;`,
    `${table} must have RLS enabled`,
  );
}

for (const policy of [
  'create policy "training programs owned"',
  'create policy "training slots owned"',
  'create policy "training slot exercises owned"',
  'create policy "training sessions owned"',
  'create policy "training session exercises owned"',
  'create policy "training set logs owned"',
]) {
  requireText(policy, `${policy} is required for user isolation`);
}

for (const fragment of [
  "create or replace function public.validate_training_session_exercise()",
  "Selected exercise does not belong to this training slot",
  "Only one alternative may be selected for a programme role in a session",
  "Exercise selection cannot change after sets have been logged",
  "create or replace function public.validate_training_set_log()",
  "External-load exercises require load_kg only",
  "Bodyweight exercises cannot have load_kg or assistance_kg",
  "Assisted exercises require assistance_kg only",
  "constraint training_set_logs_one_set_per_kind unique (training_session_exercise_id, set_kind, set_number)",
  "create unique index training_sessions_one_active_slot_idx",
]) {
  requireText(fragment, `Missing integrity rule: ${fragment}`);
}

requireText(
  "returns uuid language plpgsql security definer set search_path = public as $$",
  "The authenticated programme seed function must use a fixed search path",
);
requireText("uid uuid := auth.uid();", "Seed function must derive ownership from auth.uid()");
requireText("if pid is not null then return pid; end if;", "Seed function must be idempotent");
requireText(
  "An active rebuilt training program already exists",
  "Seed function must reject a second active rebuilt programme",
);

for (const operation of [
  "start_or_resume_training_session",
  "select_training_session_alternative",
  "save_training_set_log",
  "delete_training_set_log",
  "complete_training_session",
]) {
  requireText(`create or replace function public.${operation}`, `${operation} is required for the rebuilt adapter`);
}

for (const analyticsFunction of [
  "training_exercise_history",
  "training_previous_performance",
  "training_personal_records",
  "training_muscle_volume",
  "training_completed_sessions",
]) {
  requireText(`create or replace function public.${analyticsFunction}`, `${analyticsFunction} is required for rebuilt analytics`);
}

requireText("set_log.set_kind = 'working'", "Rebuilt analytics must exclude warm-up sets");
requireText("pg_advisory_xact_lock", "Session start must serialize concurrent retries");
requireText("on conflict on constraint training_set_logs_one_set_per_kind", "Set saves must be retry-safe");
requireText(
  "revoke all on function public.validate_training_session_exercise() from public, anon, authenticated;",
  "Trigger helpers must not inherit browser execution privileges",
);
requireText(
  "revoke all on function public.create_initial_mens_physique_program() from public, anon;",
  "Programme seed must explicitly deny the project's anon default grant",
);
requireText(
  "revoke all on function public.start_or_resume_training_session(uuid, date) from public, anon;",
  "Browser RPCs must explicitly deny the project's anon default grant",
);

for (const slot of ["Upper A", "Lower A + Abs", "Upper B", "Lower B + Arms + Forearms"]) {
  requireText(`'${slot}'`, `Missing seeded programme slot: ${slot}`);
}

for (const exercise of [
  "incline-barbell-bench-press",
  "incline-dumbbell-press",
  "smith-machine-incline-press",
  "bodyweight-pull-up",
  "assisted-pull-up",
  "lat-pulldown",
  "dumbbell-lateral-raise",
  "cable-lateral-raise",
  "machine-lateral-raise",
]) {
  requireText(`'${exercise}'`, `Missing required exercise or alternative: ${exercise}`);
}

assert.doesNotMatch(
  foundation,
  /\b(?:delete\s+from|truncate\s+table|drop\s+table)\s+public\.(?:profiles|programs|workout_days|exercises|workout_exercises|workout_sessions|set_logs|bodyweight_logs|body_measurement_logs)\b/i,
  "Foundation migration must not destroy legacy or athlete data",
);
const seedFunctionStart = foundation.indexOf("create or replace function public.create_initial_mens_physique_program()");
const seedFunctionEnd = foundation.indexOf("revoke all on function public.create_initial_mens_physique_program()", seedFunctionStart);
assert.ok(seedFunctionStart >= 0 && seedFunctionEnd > seedFunctionStart, "Programme seed function boundaries must exist");
const seedFunction = foundation.slice(seedFunctionStart, seedFunctionEnd);

assert.doesNotMatch(
  seedFunction,
  /insert\s+into\s+public\.training_sessions/i,
  "Seed must not fabricate training sessions",
);
assert.doesNotMatch(
  seedFunction,
  /insert\s+into\s+public\.training_set_logs/i,
  "Seed must not fabricate set logs",
);

console.log("Static training foundation contract checks passed.");
console.log("This validates migration content only; it does not parse or execute PostgreSQL.");

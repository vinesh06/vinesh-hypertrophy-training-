import { randomUUID } from "node:crypto";

function unquote(value) {
  return value?.replace(/^"|"$/g, "");
}

const baseUrl = unquote(process.env.LOCAL_SUPABASE_URL);
const publishableKey = unquote(process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY);

if (!baseUrl || !publishableKey) {
  throw new Error("LOCAL_SUPABASE_URL and LOCAL_SUPABASE_PUBLISHABLE_KEY are required.");
}

const localHost = new URL(baseUrl).hostname;
if (!new Set(["127.0.0.1", "localhost", "::1"]).has(localHost)) {
  throw new Error("LOCAL_SUPABASE_URL must target a local disposable Supabase instance.");
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, { method = "GET", token, body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      apikey: publishableKey,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* status is enough for this harness */ }
  return { ok: response.ok, status: response.status, data };
}

async function signUp(label) {
  const email = `${label}-${randomUUID()}@local.test`;
  const password = "Local-only-test-password-42";
  const result = await request("/auth/v1/signup", {
    method: "POST",
    body: { email, password, data: { display_name: `Local ${label}` } },
  });
  assert(result.ok && result.data?.access_token && result.data?.user?.id, "Local signup did not create an authenticated session.");
  const login = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });
  assert(login.ok && login.data?.access_token, "Local password login did not create a session.");
  return { id: result.data.user.id, token: login.data.access_token };
}

async function rpc(name, token, body = {}) {
  const result = await request(`/rest/v1/rpc/${name}`, { method: "POST", token, body });
  const databaseMessage = result.data && typeof result.data === "object"
    ? [result.data.code, result.data.message].filter(Boolean).join(" ")
    : "";
  assert(result.ok, `RPC ${name} failed with HTTP ${result.status}${databaseMessage ? `: ${databaseMessage}` : "."}`);
  return result.data;
}

async function rows(table, query, token) {
  const result = await request(`/rest/v1/${table}?${query}`, { token });
  assert(result.ok && Array.isArray(result.data), `Select from ${table} failed with HTTP ${result.status}.`);
  return result.data;
}

function first(result) {
  return Array.isArray(result) ? result[0] : result;
}

const athlete = await signUp("athlete-a");
const otherAthlete = await signUp("athlete-b");

const profile = await rows("profiles", `select=id,display_name&id=eq.${athlete.id}`, athlete.token);
assert(profile.length === 1, "Auth profile trigger did not create exactly one profile.");

await rpc("create_initial_mens_physique_program", athlete.token);
await rpc("create_initial_mens_physique_program", athlete.token);
const slots = await rows("training_program_slots", "select=id,name,weekday&order=weekday.asc", athlete.token);
assert(slots.length === 4, "The rebuilt seed did not expose exactly four training days.");
const upperA = slots.find((slot) => slot.name === "Upper A");
assert(upperA, "Upper A slot is missing.");

const alternatives = await rows("training_slot_exercises", `select=id,role_key,is_default,exercise_id,exercise_library(logging_unit)&training_slot_id=eq.${upperA.id}&order=order_index.asc`, athlete.token);
const pullAlternatives = alternatives.filter((item) => item.role_key === "vertical-pull");
const assistedPullUp = pullAlternatives.find((item) => item.exercise_library?.logging_unit === "assistance_kg");
assert(assistedPullUp, "A valid assisted pull-up alternative is missing.");

const scheduledFor = "2026-10-13";
const session = first(await rpc("start_or_resume_training_session", athlete.token, { p_training_slot_id: upperA.id, p_scheduled_for: scheduledFor }));
const resumed = first(await rpc("start_or_resume_training_session", athlete.token, { p_training_slot_id: upperA.id, p_scheduled_for: scheduledFor }));
assert(session?.id && resumed?.id === session.id, "Start/resume did not safely return the same active session.");

const sessionExercises = await rows("training_session_exercises", `select=id,training_slot_exercise_id,exercise_id,selection_revision&training_session_id=eq.${session.id}`, athlete.token);
const sessionPull = sessionExercises.find((item) => pullAlternatives.some((alternative) => alternative.id === item.training_slot_exercise_id));
assert(sessionPull, "The session did not snapshot a vertical-pull role.");
const confirmation = {
  p_training_session_exercise_id: sessionPull.id,
  p_selected_training_slot_exercise_id: assistedPullUp.id,
  p_reason: "Pull-up station unavailable.",
  p_expected_revision: sessionPull.selection_revision,
  p_request_id: randomUUID(),
  p_save_as_preference: true,
};
const confirmed = first(await rpc("confirm_training_session_substitution", athlete.token, confirmation));
assert(confirmed?.selection_revision === sessionPull.selection_revision + 1, "Confirmed substitution did not advance the selection revision.");
const retried = first(await rpc("confirm_training_session_substitution", athlete.token, confirmation));
assert(retried?.selection_revision === confirmed.selection_revision, "Identical substitution retry was not stable.");

const selectedPull = (await rows("training_session_exercises", `select=id,exercise_id,exercise_name_snapshot,selection_revision&training_session_id=eq.${session.id}&id=eq.${sessionPull.id}`, athlete.token))[0];
assert(selectedPull?.exercise_id === assistedPullUp.exercise_id, "Actual exercise selection was not persisted.");
assert(selectedPull.selection_revision === confirmed.selection_revision, "Selection revision did not persist.");

await rpc("save_training_set_log", athlete.token, { p_training_session_exercise_id: sessionPull.id, p_set_kind: "warmup", p_set_number: 1, p_load_kg: null, p_assistance_kg: 35, p_reps: 8, p_rir_actual: null, p_notes: null });
for (const setNumber of [1, 2, 3]) {
  await rpc("save_training_set_log", athlete.token, { p_training_session_exercise_id: sessionPull.id, p_set_kind: "working", p_set_number: setNumber, p_load_kg: null, p_assistance_kg: 30, p_reps: 8, p_rir_actual: 2, p_notes: null });
}
const persistedSets = await rows("training_set_logs", `select=set_kind,set_number,assistance_kg,reps,rir_actual&training_session_exercise_id=eq.${sessionPull.id}&order=set_number.asc`, athlete.token);
assert(persistedSets.length === 4, "Warm-up and working-set logs did not persist.");
assert(persistedSets.filter((set) => set.set_kind === "working").length === 3, "Working-set logs did not survive reload query.");

await rpc("complete_training_session", athlete.token, { p_training_session_id: session.id });
const completed = (await rows("training_sessions", `select=id,completed_at&id=eq.${session.id}`, athlete.token))[0];
assert(completed?.completed_at, "Completed session timestamp was not persisted.");

const history = await rpc("training_exercise_history", athlete.token, { p_exercise_id: assistedPullUp.exercise_id });
assert(Array.isArray(history) && history.some((entry) => entry.session_id === session.id), "Exercise history did not use the actual selected exercise.");
const previous = await rpc("training_previous_performance", athlete.token, { p_exercise_id: assistedPullUp.exercise_id });
assert(Array.isArray(previous) && previous[0]?.session_id === session.id, "Previous performance did not return the completed actual exercise.");
const records = await rpc("training_personal_records", athlete.token);
assert(Array.isArray(records) && records.some((record) => record.exercise_id === assistedPullUp.exercise_id), "Working-set PR query omitted the actual exercise.");
const volume = await rpc("training_muscle_volume", athlete.token, { p_from: "2026-10-01", p_to: "2026-10-31" });
assert(Array.isArray(volume) && volume.length > 0, "Working-set muscle volume returned no rows.");
const completedSessions = await rpc("training_completed_sessions", athlete.token, { p_from: "2026-10-01T00:00:00Z", p_to: "2026-10-31T23:59:59Z" });
assert(Array.isArray(completedSessions) && completedSessions.some((entry) => entry.session_id === session.id), "Completed-session history omitted the completed session.");

const otherSessions = await rows("training_sessions", "select=id", otherAthlete.token);
assert(otherSessions.length === 0, "RLS exposed another athlete's sessions.");
const forbidden = await request("/rest/v1/rpc/confirm_training_session_substitution", { method: "POST", token: otherAthlete.token, body: { ...confirmation, p_request_id: randomUUID() } });
assert(!forbidden.ok, "Cross-user substitution confirmation was not rejected.");

console.log("Local Auth/PostgREST training rebuild integration passed.");

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";

// This harness is intentionally separate from validate-local-rebuild-integration.mjs.
// It requires a dedicated, disposable Supabase stack with migrations 0001–0010
// plus proposals 0011/0012/0014/0015/0016 applied in that order.
const V2_PROGRAMME_NAME = "Vinesh Hypertrophy Training V2";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]"]);

function unquote(value) {
  return value?.replace(/^"|"$/g, "");
}

const baseUrl = unquote(process.env.LOCAL_SUPABASE_URL);
const publishableKey = unquote(process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY);

if (!baseUrl || !publishableKey) {
  throw new Error("LOCAL_SUPABASE_URL and LOCAL_SUPABASE_PUBLISHABLE_KEY are required.");
}

let parsedBaseUrl;
try {
  parsedBaseUrl = new URL(baseUrl);
} catch {
  throw new Error("LOCAL_SUPABASE_URL must be a valid loopback URL.");
}
if (!LOOPBACK_HOSTS.has(parsedBaseUrl.hostname.toLowerCase()) || parsedBaseUrl.username || parsedBaseUrl.password) {
  throw new Error("LOCAL_SUPABASE_URL must target a loopback-only disposable Supabase instance without URL credentials.");
}
if (!new Set(["http:", "https:"]).has(parsedBaseUrl.protocol)) {
  throw new Error("LOCAL_SUPABASE_URL must use HTTP or HTTPS.");
}
if (!parsedBaseUrl.port || parsedBaseUrl.port === "54321" || (parsedBaseUrl.pathname !== "/" && parsedBaseUrl.pathname !== "") || parsedBaseUrl.search || parsedBaseUrl.hash) {
  throw new Error("LOCAL_SUPABASE_URL must use an explicit isolated API port and cannot include a path, query, or fragment.");
}
const normalizedBaseUrl = parsedBaseUrl.toString().replace(/\/$/, "");

function assertNonPrivilegedPublishableKey(value) {
  if (/^sb_(?:secret|service)_/i.test(value)) {
    throw new Error("LOCAL_SUPABASE_PUBLISHABLE_KEY must not use a Supabase secret or service key format.");
  }
  const parts = value.split(".");
  if (parts.length !== 3) return;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (payload?.role === "service_role") {
      throw new Error("LOCAL_SUPABASE_PUBLISHABLE_KEY must not contain a service_role JWT.");
    }
  } catch (error) {
    if (error instanceof SyntaxError) return; // Opaque or non-JWT publishable keys are permitted.
    throw error;
  }
}
assertNonPrivilegedPublishableKey(publishableKey);

// The preview is the repository's structured canonical V2 prescription. It has
// type-only imports, so transpiling it for this test does not load application
// code or contact a database. Comparing every installed option to it catches
// any database-side omission in labels, cues, per-set targets, rest, or
// intensity instructions.
const previewSource = await readFile(new URL("../src/lib/v2-programme-preview.ts", import.meta.url), "utf8");
const previewModuleSource = ts.transpileModule(previewSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { v2PreviewSlotPlans } = await import(`data:text/javascript;base64,${Buffer.from(previewModuleSource).toString("base64")}`);
const EXPECTED_V2_OPTIONS = v2PreviewSlotPlans.flatMap(({ slot, alternatives }) => alternatives.map((option) => ({
  slotName: slot.name,
  roleKey: option.roleKey,
  isDefault: option.isDefault,
  prescriptionLabel: option.prescriptionLabel,
  executionCue: option.executionCue,
  workingSetPrescriptions: option.workingSetPrescriptions,
})));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sameJson(left, right) {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, index) => sameJson(value, right[index]));
  }
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => key === rightKeys[index] && sameJson(left[key], right[key]));
}

async function request(path, { method = "GET", token, body } = {}) {
  const response = await fetch(`${normalizedBaseUrl}${path}`, {
    method,
    redirect: "error",
    headers: {
      apikey: publishableKey,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* HTTP status is sufficient for rejected requests. */ }
  return { ok: response.ok, status: response.status, data };
}

function assertExpectedFailure(result, { code, message }, context) {
  assert(!result.ok, `${context} unexpectedly succeeded.`);
  assert(result.data?.code === code && result.data?.message === message,
    `${context} returned an unexpected failure: ${result.data?.code ?? "no code"} ${result.data?.message ?? "no message"}`);
}

function assertDirectDmlDenied(result, context) {
  assert(!result.ok && result.data?.code === "42501", `${context} must be denied by PostgreSQL permissions/RLS.`);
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

async function skipUnloggedExercises(sessionId, token, preserveIds = []) {
  const preserve = new Set(preserveIds);
  const exercises = await rows("training_session_exercises",
    `select=id,exercise_id&training_session_id=eq.${sessionId}`, token);
  for (const exercise of exercises) {
    if (preserve.has(exercise.id)) continue;
    await rpc("set_training_session_exercise_skipped", token, {
      p_training_session_exercise_id: exercise.id,
      p_is_skipped: true,
      p_reason: "Disposable local integration fixture.",
    });
  }
  return exercises.filter((exercise) => !preserve.has(exercise.id));
}

async function loadHistoryAdapter() {
  const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
  const rebuildLogic = new URL("../src/lib/training-rebuild-logic.mjs", import.meta.url).href;
  const historicalLogic = moduleUrl((await readFile(new URL("../src/lib/historical-workout-logic.mjs", import.meta.url), "utf8"))
    .replace('"./training-rebuild-logic.mjs"', JSON.stringify(rebuildLogic)));
  const source = ts.transpileModule(
    await readFile(new URL("../src/lib/training-rebuild-data.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
  ).outputText
    .replace('"./historical-workout-logic.mjs"', JSON.stringify(historicalLogic))
    .replace('"./training-rebuild-logic.mjs"', JSON.stringify(rebuildLogic));
  return (await import(moduleUrl(source))).loadPreviousPerformanceForTrainingSlot;
}

async function signUp(label) {
  const email = `v2-${label}-${randomUUID()}@local.test`;
  const password = "Local-only-v2-test-password-42";
  const signup = await request("/auth/v1/signup", {
    method: "POST",
    body: { email, password, data: { display_name: `Local V2 ${label}` } },
  });
  assert(signup.ok && signup.data?.user?.id, "Local signup did not create a disposable Auth user.");
  const login = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });
  assert(login.ok && login.data?.access_token, "Local password login did not create a session.");
  return { id: signup.data.user.id, token: login.data.access_token };
}

async function signOut(token) {
  if (token) await request("/auth/v1/logout", { method: "POST", token });
}

function malaysiaDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function previousDate(isoDate) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 2);
  return date.toISOString().slice(0, 10);
}

function assertWorkingSetPrescription(option, context) {
  assert(Array.isArray(option.working_set_prescriptions) && option.working_set_prescriptions.length === option.target_sets,
    `${context} does not have one persisted prescription for every ordinary working set.`);
  option.working_set_prescriptions.forEach((set, index) => {
    assert(set.setNumber === index + 1, `${context} has a non-sequential set number.`);
    assert(Object.hasOwn(set, "repMin") && Object.hasOwn(set, "repMax") && Object.hasOwn(set, "rirMin") && Object.hasOwn(set, "rirMax"),
      `${context} is missing per-set reps or RIR.`);
    assert(Object.hasOwn(set, "restMinSeconds") && Object.hasOwn(set, "restMaxSeconds") && Object.hasOwn(set, "technicalFailure"),
      `${context} is missing per-set rest or technique state.`);
  });
}

function assertSnapshot(snapshot, option, context, original = false) {
  const prefix = original ? "original_" : "";
  assert(snapshot[`${prefix}training_slot_exercise_id`] === option.id, `${context} option ID snapshot changed.`);
  assert(snapshot[`${prefix}prescription_label`] === option.prescription_label, `${context} prescription label snapshot changed.`);
  assert(snapshot[`${prefix}execution_cue`] === option.execution_cue, `${context} execution cue snapshot changed.`);
  assert(sameJson(snapshot[`${prefix}working_set_prescriptions`], option.working_set_prescriptions), `${context} set prescription snapshot changed.`);
}

function setPayload(set) {
  assert(!set.technicalFailure, "The historical test fixture must use a numeric V2 working set.");
  return {
    set_kind: "working",
    set_number: set.setNumber,
    load_kg: 50,
    assistance_kg: null,
    reps: set.repMax,
    rir_actual: set.rirMin,
    notes: null,
  };
}

let athlete;
let otherAthlete;
try {
  athlete = await signUp("athlete-a");
  otherAthlete = await signUp("athlete-b");

  const profile = await rows("profiles", `select=id&id=eq.${athlete.id}`, athlete.token);
  assert(profile.length === 1, "The Auth profile trigger did not create the V2 athlete profile.");

  // Applied forward migration 0014: authenticated installer is idempotent only for this exact V2 identity.
  const programmeId = first(await rpc("install_vinesh_hypertrophy_v2_program", athlete.token));
  const retriedProgrammeId = first(await rpc("install_vinesh_hypertrophy_v2_program", athlete.token));
  assert(programmeId && retriedProgrammeId === programmeId, "V2 installer retry created or returned a different programme.");

  const programmes = await rows("training_programs", `select=id,name,is_active&name=eq.${encodeURIComponent(V2_PROGRAMME_NAME)}`, athlete.token);
  assert(programmes.length === 1 && programmes[0].name === V2_PROGRAMME_NAME && programmes[0].is_active,
    "Installer did not create exactly one active authoritative V2 programme.");
  assert(programmes[0].id === programmeId, "V2 installer retry returned a programme other than the sole installed V2 programme.");
  const slots = await rows("training_program_slots", `select=id,name,weekday,training_intent,order_index&program_id=eq.${programmeId}&order=weekday.asc`, athlete.token);
  assert(sameJson(slots.map(({ name, weekday }) => ({ name, weekday })), [
    { name: "Upper A", weekday: 1 }, { name: "Lower A", weekday: 2 },
    { name: "Upper B", weekday: 4 }, { name: "Lower B", weekday: 5 }, { name: "Specialization", weekday: 6 },
  ]), "V2 training-day schedule differs from the five prescribed days.");
  assert(!slots.some((slot) => slot.weekday === 0 || slot.weekday === 3), "V2 rest days must not create training slots.");

  const options = await rows("training_slot_exercises",
    `select=id,training_slot_id,role_key,is_default,order_index,target_sets,rep_min,rep_max,rir_target,rest_seconds,progression_increment_kg,prescription_label,execution_cue,working_set_prescriptions,exercise_id,exercise_library(display_name,logging_unit)&training_slot_id=in.(${slots.map((slot) => slot.id).join(",")})&order=training_slot_id.asc,order_index.asc`, athlete.token);
  assert(options.length > 0, "V2 installer did not create exercise options.");
  options.forEach((option) => {
    assert(option.prescription_label, "Every V2 option must retain its prescription label.");
    assertWorkingSetPrescription(option, option.prescription_label);
  });
  assert(options.length === EXPECTED_V2_OPTIONS.length, "V2 installer created an unexpected number of exercise options.");
  for (const expected of EXPECTED_V2_OPTIONS) {
    const installed = options.find((option) => option.training_slot_id === slots.find((slot) => slot.name === expected.slotName)?.id
      && option.role_key === expected.roleKey && option.is_default === expected.isDefault
      && option.prescription_label === expected.prescriptionLabel);
    assert(installed, `Missing canonical V2 option: ${expected.slotName} / ${expected.prescriptionLabel}.`);
    assert(installed.execution_cue === expected.executionCue, `${expected.prescriptionLabel} execution cue differs from the canonical V2 prescription.`);
    assert(sameJson(installed.working_set_prescriptions, expected.workingSetPrescriptions),
      `${expected.prescriptionLabel} per-set reps, RIR, rest, load, or intensity instructions differ from the canonical V2 prescription.`);
  }

  // Exact sentinel from the 0014 forward migration makes the failure for a non-uniform
  // prescription easy to diagnose; the loop above compares the full V2 plan.
  const upperA = slots.find((slot) => slot.name === "Upper A");
  const press = options.find((option) => option.training_slot_id === upperA?.id && option.role_key === "low-incline-dumbbell-press" && option.is_default);
  assert(press, "V2 Upper A low-incline press option is missing.");
  assert(press.prescription_label === "Low-Incline Dumbbell Press — 15–30°", "V2 press prescription label differs from the canonical programme.");
  assert(sameJson(press.working_set_prescriptions.map((set) => [set.repMin, set.repMax, set.rirMin, set.rirMax, set.restMinSeconds, set.restMaxSeconds]), [
    [12, 12, 3, 3, 90, 90], [9, 9, 2, 2, 120, 120], [6, 8, 1, 1, 150, 150], [8, 10, 0, 0, null, null],
  ]), "V2 press per-set reps, RIR, or rest do not match the canonical prescription.");
  assert(press.working_set_prescriptions[3].loadInstruction === "Reduce load by 15%.", "V2 press load instruction changed.");
  assert(press.working_set_prescriptions[3].techniqueInstruction === "Then perform 3–5 bottom-half lengthened partials.", "V2 press intensity instruction changed.");

  // The 0014 forward migration preserves the 0010 start/resume contract and snapshots all V2 fields.
  const scheduledFor = malaysiaDate();
  const session = first(await rpc("start_or_resume_training_session", athlete.token, { p_training_slot_id: upperA.id, p_scheduled_for: scheduledFor }));
  const resumed = first(await rpc("start_or_resume_training_session", athlete.token, { p_training_slot_id: upperA.id, p_scheduled_for: scheduledFor }));
  assert(session?.id && resumed?.id === session.id, "V2 start/resume did not return the same active session.");
  const sessionPress = first(await rows("training_session_exercises",
    `select=id,training_slot_exercise_id,prescription_label,execution_cue,working_set_prescriptions,original_training_slot_exercise_id,original_prescription_label,original_execution_cue,original_working_set_prescriptions&training_session_id=eq.${session.id}&training_slot_exercise_id=eq.${press.id}`, athlete.token));
  assert(sessionPress, "V2 session did not snapshot the selected press option.");
  assertSnapshot(sessionPress, press, "V2 live session");
  assertSnapshot(sessionPress, press, "V2 live original session", true);

  for (const set of press.working_set_prescriptions) {
    await rpc("save_training_set_log", athlete.token, {
      p_training_session_exercise_id: sessionPress.id, p_set_kind: "working", p_set_number: set.setNumber,
      p_load_kg: 50, p_assistance_kg: null, p_reps: set.repMax, p_rir_actual: set.rirMin, p_notes: null,
    });
  }
  const rejectedIntensityRecord = await request("/rest/v1/rpc/save_training_set_log", {
    method: "POST", token: athlete.token,
    body: { p_training_session_exercise_id: sessionPress.id, p_set_kind: "lengthened_partials", p_set_number: 5, p_load_kg: 42.5, p_assistance_kg: null, p_reps: 4, p_rir_actual: 0, p_notes: null },
  });
  assertExpectedFailure(rejectedIntensityRecord, { code: "P0001", message: "Set kind must be warmup or working" }, "Intensity-segment logging");
  const pressSets = await rows("training_set_logs", `select=set_kind,set_number,reps,rir_actual&training_session_exercise_id=eq.${sessionPress.id}&order=set_number.asc`, athlete.token);
  assert(pressSets.length === press.target_sets && pressSets.every((set) => set.set_kind === "working"),
    "V2 intensity instructions created an unexpected ordinary working-set record.");
  const skippedSessionExercises = await skipUnloggedExercises(session.id, athlete.token, [sessionPress.id]);
  const skippedExercise = skippedSessionExercises.find((exercise) => exercise.exercise_id !== press.exercise_id);
  assert(skippedExercise, "The local slot must provide a distinct skipped exercise for the history query check.");
  await rpc("complete_training_session", athlete.token, { p_training_session_id: session.id });

  // Exercise the same application query and result mapping against local
  // PostgREST with real Auth JWTs. This remains guarded to loopback above.
  const loadPreviousPerformance = await loadHistoryAdapter();
  const authenticatedClient = (token) => createClient(baseUrl, publishableKey, {
    accessToken: async () => token,
  });
  const previousPerformance = await loadPreviousPerformance(authenticatedClient(athlete.token), upperA.id, press.exercise_id);
  assert(!previousPerformance.error && previousPerformance.data.status === "available",
    "The actual workout-history query did not return the owner's completed exercise history.");
  assert(previousPerformance.data.performance.sessionId === session.id
    && previousPerformance.data.performance.scheduledFor === scheduledFor
    && previousPerformance.data.performance.exerciseId === press.exercise_id
    && previousPerformance.data.performance.sets.length === press.target_sets
    && previousPerformance.data.performance.sets.every((set) => set.set_kind === "working"),
  "The actual workout-history query returned the wrong session, exercise, date, or working-set rows.");
  const crossOwnerHistory = await loadPreviousPerformance(authenticatedClient(otherAthlete.token), upperA.id, press.exercise_id);
  assert(!crossOwnerHistory.error && crossOwnerHistory.data.status === "none",
    "The actual workout-history query exposed another user's session through PostgREST.");
  const skippedHistory = await loadPreviousPerformance(authenticatedClient(athlete.token), upperA.id, skippedExercise.exercise_id);
  assert(!skippedHistory.error && skippedHistory.data.status === "none",
    "The actual workout-history query included a skipped exercise.");

  // The 0014 replacement for the 0011 substitution RPC updates current V2
  // fields while its trigger preserves immutable original V2 snapshots.
  const lowerA = slots.find((slot) => slot.name === "Lower A");
  const lowerOptions = options.filter((option) => option.training_slot_id === lowerA?.id);
  const alternativePair = lowerOptions.find((option) => lowerOptions.filter((candidate) => candidate.role_key === option.role_key).length > 1 && option.is_default);
  const alternative = alternativePair && lowerOptions.find((option) => option.role_key === alternativePair.role_key && option.id !== alternativePair.id);
  assert(alternativePair && alternative, "V2 Lower A must expose a permitted alternative for snapshot testing.");
  const substitutionSession = first(await rpc("start_or_resume_training_session", athlete.token, { p_training_slot_id: lowerA.id, p_scheduled_for: scheduledFor }));
  const substitutionExercise = first(await rows("training_session_exercises",
    `select=id,selection_revision,training_slot_exercise_id,prescription_label,execution_cue,working_set_prescriptions,original_training_slot_exercise_id,original_prescription_label,original_execution_cue,original_working_set_prescriptions&training_session_id=eq.${substitutionSession.id}&training_slot_exercise_id=eq.${alternativePair.id}`, athlete.token));
  assert(substitutionExercise, "V2 substitution session did not start with the default option.");
  const substitutionRequest = {
    p_training_session_exercise_id: substitutionExercise.id, p_selected_training_slot_exercise_id: alternative.id,
    p_reason: "Disposable V2 integration alternative check.", p_expected_revision: substitutionExercise.selection_revision,
    p_request_id: randomUUID(), p_save_as_preference: false,
  };
  const substituted = first(await rpc("confirm_training_session_substitution", athlete.token, substitutionRequest));
  const retriedSubstitution = first(await rpc("confirm_training_session_substitution", athlete.token, substitutionRequest));
  assert(substituted?.selection_revision === substitutionExercise.selection_revision + 1 && retriedSubstitution?.selection_revision === substituted.selection_revision,
    "V2 substitution is not idempotent.");
  const substitutedSnapshot = first(await rows("training_session_exercises",
    `select=id,training_slot_exercise_id,prescription_label,execution_cue,working_set_prescriptions,original_training_slot_exercise_id,original_prescription_label,original_execution_cue,original_working_set_prescriptions&training_session_id=eq.${substitutionSession.id}&id=eq.${substitutionExercise.id}`, athlete.token));
  assertSnapshot(substitutedSnapshot, alternative, "V2 selected alternative");
  assertSnapshot(substitutedSnapshot, alternativePair, "V2 original alternative", true);
  await skipUnloggedExercises(substitutionSession.id, athlete.token);
  await rpc("complete_training_session", athlete.token, { p_training_session_id: substitutionSession.id });

  // The 0014 replacement historical RPC copies option-owned V2 fields;
  // it never accepts snapshot data from the caller.
  const upperB = slots.find((slot) => slot.name === "Upper B");
  const historicalOption = options.find((option) => option.training_slot_id === upperB?.id && option.is_default && !option.working_set_prescriptions[0].technicalFailure);
  assert(historicalOption, "V2 historical-session fixture option is missing.");
  const historicalPayload = [{ training_slot_exercise_id: historicalOption.id, sets: [setPayload(historicalOption.working_set_prescriptions[0])] }];
  const historicalRequestId = randomUUID();
  const historical = first(await rpc("record_completed_training_session", athlete.token, {
    p_training_slot_id: upperB.id, p_occurred_on: previousDate(scheduledFor), p_request_id: historicalRequestId, p_exercises: historicalPayload,
  }));
  const retriedHistorical = first(await rpc("record_completed_training_session", athlete.token, {
    p_training_slot_id: upperB.id, p_occurred_on: previousDate(scheduledFor), p_request_id: historicalRequestId, p_exercises: historicalPayload,
  }));
  assert(historical?.id && retriedHistorical?.id === historical.id, "V2 historical-session retry is not idempotent.");
  const historicalSnapshot = first(await rows("training_session_exercises",
    `select=id,training_slot_exercise_id,prescription_label,execution_cue,working_set_prescriptions,original_training_slot_exercise_id,original_prescription_label,original_execution_cue,original_working_set_prescriptions&training_session_id=eq.${historical.id}`, athlete.token));
  assertSnapshot(historicalSnapshot, historicalOption, "V2 historical session");
  assertSnapshot(historicalSnapshot, historicalOption, "V2 historical original session", true);

  // These are the proposal-backed analytics data paths. The app-level coach has
  // no database RPC: browser recommendation rendering remains a separate E2E test.
  const history = await rpc("training_exercise_history", athlete.token, { p_exercise_id: press.exercise_id });
  const previous = await rpc("training_previous_performance", athlete.token, { p_exercise_id: press.exercise_id });
  const records = await rpc("training_personal_records", athlete.token);
  const volume = await rpc("training_muscle_volume", athlete.token, { p_from: previousDate(scheduledFor), p_to: scheduledFor });
  const completedSessions = await rpc("training_completed_sessions", athlete.token, { p_from: `${previousDate(scheduledFor)}T00:00:00Z`, p_to: `${scheduledFor}T23:59:59Z` });
  assert(history.some((entry) => entry.session_id === session.id) && previous[0]?.session_id === session.id, "V2 live working sets are absent from history.");
  assert(records.some((entry) => entry.exercise_id === press.exercise_id) && volume.length > 0,
    "V2 working sets are absent from analytics.");
  assert(completedSessions.some((entry) => entry.session_id === session.id) && completedSessions.some((entry) => entry.session_id === historical.id),
    "V2 completed-session history omitted live or historical data.");

  // A different active rebuilt programme must block V2 installation, and RLS/
  // SECURITY DEFINER ownership checks must not expose athlete A to athlete B.
  await rpc("create_initial_mens_physique_program", otherAthlete.token);
  const conflict = await request("/rest/v1/rpc/install_vinesh_hypertrophy_v2_program", { method: "POST", token: otherAthlete.token, body: {} });
  assertExpectedFailure(conflict, {
    code: "P0001",
    message: "An active rebuilt training programme already exists; reset or deactivate it through the approved migration flow before installing V2",
  }, "Active-programme conflict");
  const otherProgrammes = await rows("training_programs", `select=id&id=eq.${programmeId}`, otherAthlete.token);
  const otherSessions = await rows("training_sessions", `select=id&id=eq.${session.id}`, otherAthlete.token);
  assert(otherProgrammes.length === 0 && otherSessions.length === 0, "RLS exposed another athlete's V2 programme or session.");
  const crossUserStart = await request("/rest/v1/rpc/start_or_resume_training_session", {
    method: "POST", token: otherAthlete.token, body: { p_training_slot_id: upperA.id, p_scheduled_for: scheduledFor },
  });
  const crossUserSubstitution = await request("/rest/v1/rpc/confirm_training_session_substitution", {
    method: "POST", token: otherAthlete.token, body: { ...substitutionRequest, p_request_id: randomUUID() },
  });
  assertExpectedFailure(crossUserStart, { code: "P0001", message: "Training slot is not available to this user" }, "Cross-user session start");
  assertExpectedFailure(crossUserSubstitution, { code: "P0001", message: "Session exercise is unavailable" }, "Cross-user substitution");

  // 0011/0012 revoke browser DML on these audited tables. Attempt valid-shaped
  // cross-user writes and verify both a PostgreSQL denial and unchanged owner rows.
  const ownerSessionExercisesBefore = await rows("training_session_exercises", `select=id&training_session_id=eq.${session.id}`, athlete.token);
  const ownerSetLogsBefore = await rows("training_set_logs", `select=id&training_session_exercise_id=eq.${sessionPress.id}`, athlete.token);
  const ownerSessionsBefore = await rows("training_sessions", `select=id&id=eq.${session.id}`, athlete.token);
  const directSessionExercise = await request("/rest/v1/training_session_exercises", {
    method: "POST", token: otherAthlete.token,
    body: { training_session_id: session.id, training_slot_exercise_id: press.id, exercise_id: press.exercise_id, exercise_name_snapshot: "Unauthorized", order_index: 99, target_sets: 1, rep_min: 1, rep_max: 1, rir_target: 0, rest_seconds: 30 },
  });
  const directSetLog = await request("/rest/v1/training_set_logs", {
    method: "POST", token: otherAthlete.token,
    body: { training_session_exercise_id: sessionPress.id, set_kind: "working", set_number: 30, load_kg: 50, assistance_kg: null, reps: 1, rir_actual: 0 },
  });
  const directSession = await request("/rest/v1/training_sessions", {
    method: "POST", token: otherAthlete.token,
    body: { user_id: athlete.id, training_slot_id: upperA.id, scheduled_for: scheduledFor },
  });
  assertDirectDmlDenied(directSessionExercise, "Direct cross-user training_session_exercises insert");
  assertDirectDmlDenied(directSetLog, "Direct cross-user training_set_logs insert");
  assertDirectDmlDenied(directSession, "Direct cross-user training_sessions insert");
  assert((await rows("training_session_exercises", `select=id&training_session_id=eq.${session.id}`, athlete.token)).length === ownerSessionExercisesBefore.length,
    "Direct cross-user exercise DML changed owner data.");
  assert((await rows("training_set_logs", `select=id&training_session_exercise_id=eq.${sessionPress.id}`, athlete.token)).length === ownerSetLogsBefore.length,
    "Direct cross-user set-log DML changed owner data.");
  assert((await rows("training_sessions", `select=id&id=eq.${session.id}`, athlete.token)).length === ownerSessionsBefore.length,
    "Direct cross-user session DML changed owner data.");

  console.log("V2 local Auth/PostgREST integration passed against the caller-provided disposable Supabase stack.");
} finally {
  // Publishable-key Auth API supports session revocation, not administrative user deletion.
  // Disposable users and their rows are therefore removed by tearing down the dedicated stack.
  await Promise.allSettled([signOut(athlete?.token), signOut(otherAthlete?.token)]);
}

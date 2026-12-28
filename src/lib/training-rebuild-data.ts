import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  BodyweightTrendPoint,
  CompletedTrainingSession,
  HistoricalTrainingSessionResult,
  HistoricalTrainingSessionSubmission,
  RebuiltTrainingProgram,
  RebuiltPreviousPerformance,
  RebuiltTrainingSession,
  RebuiltTrainingSlot,
  RebuiltPreviousPerformanceState,
  TrainingAlternative,
  TrainingHistoryEntry,
  TrainingLoggingUnit,
  TrainingMuscleVolume,
  TrainingPersonalRecord,
  TrainingSessionExercise,
  TrainingSetDraft,
  TrainingSetLog,
  TrainingWorkingSetPrescription,
} from "./training-rebuild-types";
import { historicalWorkoutPayload, validateHistoricalWorkoutSubmission } from "./historical-workout-logic.mjs";
import { VINESH_HYPERTROPHY_V2_PROGRAMME_NAME, VINESH_HYPERTROPHY_V3_PROGRAMME_NAME, classifyV2ProgrammeSelection, classifyV3ProgrammeSelection, selectPreviousComparablePerformance, selectRecentComparablePerformances, validateRebuiltSessionSubstitutionRequest, validateTrainingSessionExerciseSkip } from "./training-rebuild-logic.mjs";
import type { LoggedSession } from "./rebuilt-progress-logic.mjs";
import { isDeloadWeek, resolveProgrammeWeek } from "./training-programme-cycle.mjs";

/**
 * The 0010 tables are deliberately kept separate from the legacy generated
 * database type file until `supabase gen types` can run against a verified
 * database. This boundary keeps all temporary `any` database decoding in one
 * module while exposing typed, camel-cased application DTOs to the UI.
 */
export type RebuiltTrainingClient = SupabaseClient;

export type RebuiltDataResult<T> =
  | { data: T; error: null }
  | { data: null; error: Error };

export type V2ProgrammeSelection =
  | { kind: "active"; program: RebuiltTrainingProgram; slots: RebuiltTrainingSlot[] }
  | { kind: "not_installed" }
  | { kind: "other_active"; programmeName: string }
  | { kind: "inactive"; programmeName: string }
  | { kind: "invalid"; programmeName: string };

type RawRecord = Record<string, unknown>;

function failure<T>(message: string): RebuiltDataResult<T> {
  return { data: null, error: new Error(message) };
}

function databaseFailure<T>(error: { message: string } | null): RebuiltDataResult<T> {
  return failure(error?.message || "The training data could not be loaded.");
}

function historicalWorkoutFailure<T>(message: string | undefined): RebuiltDataResult<T> {
  const value = message || "";
  if (/Authentication required/i.test(value)) return failure("Sign in again before recording a historical workout.");
  if (/must be dated before today/i.test(value)) return failure("Choose a date before today in Malaysia time.");
  if (/Training slot is not available/i.test(value)) return failure("That programme workout is no longer available to your account.");
  if (/already used for a different historical workout/i.test(value)) return failure("This submission changed after it started. Review it and submit it as a new workout.");
  if (/A workout already exists/i.test(value)) return failure("A workout is already recorded for this programme slot and date.");
  if (/permitted option|Only one alternative|completed sets/i.test(value)) return failure("Review the selected exercises and completed sets before trying again.");
  if (/load_kg|assistance|reps|RIR|set/i.test(value)) return failure("One or more set details are not valid for the selected exercise.");
  return failure("Historical workout could not be saved. Your entries are still available to retry.");
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function nullableText(value: unknown) {
  return typeof value === "string" ? value : null;
}

function number(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNumber(value: unknown) {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function loggingUnit(value: unknown): TrainingLoggingUnit {
  if (value === "bodyweight" || value === "assistance_kg" || value === "external_load_kg") return value;
  throw new Error("Training exercise has an invalid logging unit.");
}

function asRecord(value: unknown): RawRecord {
  return value && typeof value === "object" ? value as RawRecord : {};
}

function workingSetPrescriptions(value: unknown): TrainingWorkingSetPrescription[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const row = asRecord(item);
    const setNumber = number(row.setNumber ?? row.set_number);
    const technicalFailure = row.technicalFailure === true || row.technical_failure === true;
    const repMin = nullableNumber(row.repMin ?? row.rep_min);
    const repMax = nullableNumber(row.repMax ?? row.rep_max);
    const rirMin = nullableNumber(row.rirMin ?? row.rir_min ?? row.rirTarget ?? row.rir_target);
    const rirMax = nullableNumber(row.rirMax ?? row.rir_max ?? row.rirTarget ?? row.rir_target);
    const restMinSeconds = nullableNumber(row.restMinSeconds ?? row.rest_min_seconds ?? row.restSeconds ?? row.rest_seconds);
    const restMaxSeconds = nullableNumber(row.restMaxSeconds ?? row.rest_max_seconds ?? row.restSeconds ?? row.rest_seconds);
    if (!setNumber || (technicalFailure ? repMin !== null || repMax !== null || rirMin !== null || rirMax !== null : repMin === null || repMax === null || repMin < 1 || repMax < repMin || rirMin === null || rirMax === null || rirMin < 0 || rirMax < rirMin) || (restMinSeconds === null) !== (restMaxSeconds === null) || (restMinSeconds !== null && (restMinSeconds < 30 || restMaxSeconds! < restMinSeconds))) return [];
    return [{
      setNumber,
      repMin,
      repMax,
      rirMin,
      rirMax,
      restMinSeconds,
      restMaxSeconds,
      technicalFailure,
      loadInstruction: nullableText(row.loadInstruction ?? row.load_instruction),
      techniqueInstruction: nullableText(row.techniqueInstruction ?? row.technique_instruction),
    }];
  }).sort((left, right) => left.setNumber - right.setNumber);
}

function textList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function sessionFromRow(row: RawRecord): RebuiltTrainingSession {
  return {
    id: text(row.id),
    trainingSlotId: text(row.training_slot_id),
    scheduledFor: text(row.scheduled_for),
    startedAt: text(row.started_at),
    completedAt: nullableText(row.completed_at),
  };
}

function setFromRow(row: RawRecord): TrainingSetLog {
  return {
    id: text(row.id) || undefined,
    sessionExerciseId: text(row.training_session_exercise_id),
    set_kind: text(row.set_kind) === "warmup" ? "warmup" : "working",
    set_number: number(row.set_number),
    load_kg: nullableNumber(row.load_kg),
    assistance_kg: nullableNumber(row.assistance_kg),
    reps: number(row.reps),
    rir_actual: nullableNumber(row.rir_actual),
    notes: nullableText(row.notes),
  };
}

function alternativeFromRow(row: RawRecord): TrainingAlternative {
  const exercise = asRecord(row.exercise_library);
  return {
    id: text(row.id),
    roleKey: text(row.role_key),
    isDefault: Boolean(row.is_default),
    orderIndex: number(row.order_index),
    targetSets: number(row.target_sets),
    repMin: number(row.rep_min),
    repMax: number(row.rep_max),
    rirTarget: number(row.rir_target),
    restSeconds: number(row.rest_seconds),
    progressionIncrementKg: nullableNumber(row.progression_increment_kg),
    prescriptionLabel: nullableText(row.prescription_label),
    executionCue: nullableText(row.execution_cue),
    supersetGroup: nullableText(row.superset_group),
    workingSetPrescriptions: workingSetPrescriptions(row.working_set_prescriptions),
    exercise: {
      id: text(row.exercise_id),
      displayName: text(exercise.display_name),
      description: nullableText(exercise.description),
      loggingUnit: loggingUnit(exercise.logging_unit),
      equipment: Array.isArray(exercise.equipment) ? exercise.equipment.filter((item): item is string => typeof item === "string") : [],
    },
  };
}

export async function loadV2RebuiltProgram(
  client: RebuiltTrainingClient,
): Promise<RebuiltDataResult<V2ProgrammeSelection>> {
  const { data: v2Rows, error: programError } = await client
    .from("training_programs")
    .select("id, name, start_date, is_active, programme_guidance")
    .eq("name", VINESH_HYPERTROPHY_V2_PROGRAMME_NAME)
    .limit(2);
  if (programError) return databaseFailure(programError);
  const programmeRows = (v2Rows || []) as RawRecord[];
  if (programmeRows.length > 1) return { data: { kind: "invalid", programmeName: VINESH_HYPERTROPHY_V2_PROGRAMME_NAME }, error: null };
  if (!programmeRows.length) {
    const { data: otherRows, error: otherError } = await client
      .from("training_programs")
      .select("name")
      .eq("is_active", true)
      .neq("name", VINESH_HYPERTROPHY_V2_PROGRAMME_NAME)
      .limit(1);
    if (otherError) return databaseFailure(otherError);
    const otherProgramRow = (otherRows || [])[0];
    const selection = classifyV2ProgrammeSelection({
      programme: null,
      otherActiveProgramme: otherProgramRow ? asRecord(otherProgramRow) : null,
    });
    return { data: selection, error: null };
  }

  const program = programmeRows[0];
  if (!Boolean(program.is_active)) {
    const { data: otherRows, error: otherError } = await client
      .from("training_programs")
      .select("name")
      .eq("is_active", true)
      .neq("name", VINESH_HYPERTROPHY_V2_PROGRAMME_NAME)
      .limit(1);
    if (otherError) return databaseFailure(otherError);
    const otherProgramRow = (otherRows || [])[0];
    const selection = classifyV2ProgrammeSelection({
      programme: { name: text(program.name), isActive: false },
      otherActiveProgramme: otherProgramRow ? asRecord(otherProgramRow) : null,
    });
    return { data: selection, error: null };
  }
  const { data: slotRows, error: slotError } = await client
    .from("training_program_slots")
    .select("id, program_id, weekday, name, training_intent, order_index")
    .eq("program_id", program.id)
    .order("weekday")
    .order("order_index");
  if (slotError) return databaseFailure(slotError);

  const slots: RebuiltTrainingSlot[] = ((slotRows || []) as RawRecord[]).map((slot) => ({
    id: text(slot.id),
    programId: text(slot.program_id),
    weekday: number(slot.weekday),
    name: text(slot.name),
    trainingIntent: text(slot.training_intent),
    orderIndex: number(slot.order_index),
  }));
  const selection = classifyV2ProgrammeSelection({
    programme: { name: text(program.name), isActive: true },
    otherActiveProgramme: null,
    slots,
  });
  if (selection.kind !== "active") return { data: selection, error: null };
  return { data: { kind: "active", program: { id: text(program.id), name: text(program.name), startDate: text(program.start_date), programmeGuidance: textList(program.programme_guidance), cycleRestart: null }, slots }, error: null };
}

export function v2ProgrammeSelectionMessage(selection: Exclude<V2ProgrammeSelection, { kind: "active" }>) {
  switch (selection.kind) {
    case "not_installed": return "V2 is not installed for this account.";
    case "other_active": return `${selection.programmeName} is active. It will not be presented as V2 or replaced automatically.`;
    case "inactive": return "V2 is installed but inactive. It will not be reinstalled or activated automatically.";
    case "invalid": return "V2 is installed but its required five-day schedule is invalid. No workout can be started.";
  }
}

export type V3ProgrammeSelection =
  | { kind: "active"; program: RebuiltTrainingProgram; slots: RebuiltTrainingSlot[] }
  | { kind: "not_installed" }
  | { kind: "other_active"; programmeName: string }
  | { kind: "inactive"; programmeName: string }
  | { kind: "invalid"; programmeName: string };

/**
 * The V3 counterpart to loadV2RebuiltProgram. `cycle_restart_date`/
 * `cycle_restart_week` are 0017 columns; tolerated the same way as
 * `superset_group` so a V3 programme row from a partially-migrated project
 * (should never happen in practice, since V3 cannot be installed before
 * 0017 adds its installer) still loads rather than hard-failing.
 */
export async function loadV3RebuiltProgram(
  client: RebuiltTrainingClient,
): Promise<RebuiltDataResult<V3ProgrammeSelection>> {
  const { data: v3Rows, error: programError } = await withOptionalColumnFallback(
    () => client.from("training_programs").select("id, name, start_date, is_active, programme_guidance, cycle_restart_date, cycle_restart_week").eq("name", VINESH_HYPERTROPHY_V3_PROGRAMME_NAME).limit(2),
    () => client.from("training_programs").select("id, name, start_date, is_active, programme_guidance").eq("name", VINESH_HYPERTROPHY_V3_PROGRAMME_NAME).limit(2),
  );
  if (programError) return databaseFailure(programError);
  const programmeRows = (v3Rows || []) as RawRecord[];
  if (programmeRows.length > 1) return { data: { kind: "invalid", programmeName: VINESH_HYPERTROPHY_V3_PROGRAMME_NAME }, error: null };
  if (!programmeRows.length) {
    const { data: otherRows, error: otherError } = await client
      .from("training_programs")
      .select("name")
      .eq("is_active", true)
      .neq("name", VINESH_HYPERTROPHY_V3_PROGRAMME_NAME)
      .limit(1);
    if (otherError) return databaseFailure(otherError);
    const otherProgramRow = (otherRows || [])[0];
    const selection = classifyV3ProgrammeSelection({
      programme: null,
      otherActiveProgramme: otherProgramRow ? asRecord(otherProgramRow) : null,
    });
    return { data: selection, error: null };
  }

  const program = programmeRows[0];
  if (!Boolean(program.is_active)) {
    const { data: otherRows, error: otherError } = await client
      .from("training_programs")
      .select("name")
      .eq("is_active", true)
      .neq("name", VINESH_HYPERTROPHY_V3_PROGRAMME_NAME)
      .limit(1);
    if (otherError) return databaseFailure(otherError);
    const otherProgramRow = (otherRows || [])[0];
    const selection = classifyV3ProgrammeSelection({
      programme: { name: text(program.name), isActive: false },
      otherActiveProgramme: otherProgramRow ? asRecord(otherProgramRow) : null,
    });
    return { data: selection, error: null };
  }
  const { data: slotRows, error: slotError } = await client
    .from("training_program_slots")
    .select("id, program_id, weekday, name, training_intent, order_index")
    .eq("program_id", program.id)
    .order("weekday")
    .order("order_index");
  if (slotError) return databaseFailure(slotError);

  const slots: RebuiltTrainingSlot[] = ((slotRows || []) as RawRecord[]).map((slot) => ({
    id: text(slot.id),
    programId: text(slot.program_id),
    weekday: number(slot.weekday),
    name: text(slot.name),
    trainingIntent: text(slot.training_intent),
    orderIndex: number(slot.order_index),
  }));
  const selection = classifyV3ProgrammeSelection({
    programme: { name: text(program.name), isActive: true },
    otherActiveProgramme: null,
    slots,
  });
  if (selection.kind !== "active") return { data: selection, error: null };
  const restartDate = nullableText(program.cycle_restart_date);
  const restartWeek = nullableNumber(program.cycle_restart_week);
  return {
    data: {
      kind: "active",
      program: {
        id: text(program.id), name: text(program.name), startDate: text(program.start_date), programmeGuidance: textList(program.programme_guidance),
        cycleRestart: restartDate && restartWeek ? { restartDate, restartWeek } : null,
      },
      slots,
    },
    error: null,
  };
}

export function v3ProgrammeSelectionMessage(selection: Exclude<V3ProgrammeSelection, { kind: "active" }>) {
  switch (selection.kind) {
    case "not_installed": return "V3 is not installed for this account.";
    case "other_active": return `${selection.programmeName} is active. It will not be presented as V3 or replaced automatically.`;
    case "inactive": return "V3 is installed but inactive. It will not be reinstalled or activated automatically.";
    case "invalid": return "V3 is installed but its required five-day schedule is invalid. No workout can be started.";
  }
}

export type ActiveRebuiltProgramme =
  | { status: "active"; version: "v2" | "v3"; program: RebuiltTrainingProgram; slots: RebuiltTrainingSlot[] }
  // neverInstalled is true only when neither V2 nor any other rebuilt
  // programme has ever been installed for this account at all — the one
  // case where a screen should offer to install V2 or show a plain
  // "nothing installed yet" empty state, rather than an explicit error
  // (inactive, invalid schedule, some other installed-but-inactive
  // programme, etc., all of which must never be silently reinstalled or
  // activated).
  | { status: "unavailable"; message: string; neverInstalled: boolean };

/**
 * The single entry point every rebuilt-training screen must use to find
 * which programme (V2 or V3) is actually active for the current user,
 * instead of each screen re-deriving the same V2-then-V3 fallback on its
 * own and risking drift between them. V2 is checked first — the
 * long-established canonical check, no behaviour change for any
 * V2-only account — and only when V2 itself reports "some other rebuilt
 * programme is active" is V3's own, equally explicit, equally
 * schedule-validated selector asked to confirm it. Every programme this
 * ever treats as current still passes its own full identity+schedule
 * check in loadV2RebuiltProgram or loadV3RebuiltProgram; this never
 * introduces a generic, under-validated "whichever programme is active"
 * lookup.
 */
export async function loadActiveRebuiltProgramme(
  client: RebuiltTrainingClient,
): Promise<RebuiltDataResult<ActiveRebuiltProgramme>> {
  const v2 = await loadV2RebuiltProgram(client);
  if (v2.error) return v2;

  if (v2.data.kind === "active") {
    return { data: { status: "active", version: "v2", program: v2.data.program, slots: v2.data.slots }, error: null };
  }

  if (v2.data.kind === "other_active") {
    const v3 = await loadV3RebuiltProgram(client);
    if (v3.error) return v3;
    if (v3.data.kind === "active") {
      return { data: { status: "active", version: "v3", program: v3.data.program, slots: v3.data.slots }, error: null };
    }
    // Some other (non-V2, non-V3) programme is active — not representable
    // by either explicit selector, and never "never installed".
    return {
      data: { status: "unavailable", message: v3.data.kind === "not_installed" ? v2ProgrammeSelectionMessage(v2.data) : v3ProgrammeSelectionMessage(v3.data), neverInstalled: false },
      error: null,
    };
  }

  return { data: { status: "unavailable", message: v2ProgrammeSelectionMessage(v2.data), neverInstalled: v2.data.kind === "not_installed" }, error: null };
}

/**
 * Columns added by the not-yet-applied 0017 proposal (`superset_group`,
 * `cycle_restart_date`/`cycle_restart_week`) are either display-only or
 * cannot be populated before 0017's installer exists, so a query missing
 * them must never break the whole page. PostgREST fails an entire select if
 * any named column doesn't exist yet, so this tries the fuller select first
 * and transparently falls back to the column-less one on an undefined-
 * column error (Postgres 42703) — this lets the current V2 live page keep
 * working even if this code is deployed before 0017 is applied, and self-
 * upgrades once it is, with no flag needed.
 *
 * Both query thunks must each use a literal `.select("...")` string, not a
 * template literal built from a shared column list — supabase-js parses a
 * literal select string at the type level to infer the exact row shape, and
 * a non-literal (interpolated) string defeats that parser, cascading into
 * `ParserError`/`GenericStringError` types everywhere the result is used.
 * Confirmed by `tsc --noEmit` after an earlier, more DRY version of this
 * helper broke exactly that way.
 */
function isMissingColumnError(error: { code?: string; message: string } | null) {
  return error?.code === "42703" || /column .* does not exist/i.test(error?.message || "");
}

async function withOptionalColumnFallback<T>(
  withExtraColumns: () => PromiseLike<{ data: T; error: { code?: string; message: string } | null }>,
  withoutExtraColumns: () => PromiseLike<{ data: T; error: { code?: string; message: string } | null }>,
) {
  const attempt = await withExtraColumns();
  if (!attempt.error || !isMissingColumnError(attempt.error)) return attempt;
  return await withoutExtraColumns();
}

export async function loadSlotAlternatives(
  client: RebuiltTrainingClient,
  trainingSlotId: string,
): Promise<RebuiltDataResult<TrainingAlternative[]>> {
  const { data, error } = await withOptionalColumnFallback(
    () => client
      .from("training_slot_exercises")
      .select("id, role_key, is_default, exercise_id, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, prescription_label, execution_cue, superset_group, working_set_prescriptions, exercise_library(id, display_name, description, logging_unit, equipment)")
      .eq("training_slot_id", trainingSlotId)
      .order("order_index")
      .order("is_default", { ascending: false }),
    () => client
      .from("training_slot_exercises")
      .select("id, role_key, is_default, exercise_id, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, prescription_label, execution_cue, working_set_prescriptions, exercise_library(id, display_name, description, logging_unit, equipment)")
      .eq("training_slot_id", trainingSlotId)
      .order("order_index")
      .order("is_default", { ascending: false }),
  );
  if (error) return databaseFailure(error);

  try {
    return { data: ((data || []) as RawRecord[]).map(alternativeFromRow), error: null };
  } catch (decodeError) {
    return failure(decodeError instanceof Error ? decodeError.message : "Training alternatives could not be decoded.");
  }
}

export async function startOrResumeRebuiltSession(
  client: RebuiltTrainingClient,
  trainingSlotId: string,
  scheduledFor: string,
): Promise<RebuiltDataResult<RebuiltTrainingSession>> {
  const { data, error } = await client.rpc("start_or_resume_training_session", {
    p_training_slot_id: trainingSlotId,
    p_scheduled_for: scheduledFor,
  });
  if (error) return databaseFailure(error);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return failure("The training session could not be started.");
  return { data: sessionFromRow(asRecord(row)), error: null };
}

export async function recordHistoricalTrainingSession(
  client: RebuiltTrainingClient,
  submission: HistoricalTrainingSessionSubmission,
  malaysiaToday: string,
): Promise<RebuiltDataResult<HistoricalTrainingSessionResult>> {
  const validationError = validateHistoricalWorkoutSubmission(submission, malaysiaToday);
  if (validationError) return failure(validationError);
  const { data, error } = await client.rpc("record_completed_training_session", {
    p_training_slot_id: submission.trainingSlotId,
    p_occurred_on: submission.occurredOn,
    p_request_id: submission.requestId,
    p_exercises: historicalWorkoutPayload(submission),
  });
  if (error) return historicalWorkoutFailure(error.message);
  const row = asRecord(Array.isArray(data) ? data[0] : data);
  const id = text(row.id); const occurredOn = text(row.occurred_on); const completedAt = text(row.completed_at);
  if (!id || !occurredOn || !completedAt) return failure("Historical workout could not be confirmed. Keep this form open and retry it.");
  return { data: { id, occurredOn, completedAt }, error: null };
}

export async function loadRebuiltSession(
  client: RebuiltTrainingClient,
  sessionId: string,
): Promise<RebuiltDataResult<{ session: RebuiltTrainingSession; exercises: TrainingSessionExercise[]; logs: TrainingSetLog[] }>> {
  const { data: sessionRow, error: sessionError } = await client
    .from("training_sessions")
    .select("id, training_slot_id, scheduled_for, started_at, completed_at")
    .eq("id", sessionId)
    .maybeSingle();
  if (sessionError) return databaseFailure(sessionError);
  if (!sessionRow) return failure("This training session is not available.");

  const { data: exerciseRows, error: exerciseError } = await withOptionalColumnFallback(
    () => client
      .from("training_session_exercises")
      .select("id, training_slot_exercise_id, exercise_id, exercise_name_snapshot, selection_revision, skipped_at, skipped_reason, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, prescription_label, execution_cue, superset_group, working_set_prescriptions, exercise_library!exercise_id(logging_unit)")
      .eq("training_session_id", sessionId)
      .order("order_index"),
    () => client
      .from("training_session_exercises")
      .select("id, training_slot_exercise_id, exercise_id, exercise_name_snapshot, selection_revision, skipped_at, skipped_reason, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, prescription_label, execution_cue, working_set_prescriptions, exercise_library!exercise_id(logging_unit)")
      .eq("training_session_id", sessionId)
      .order("order_index"),
  );
  if (exerciseError) return databaseFailure(exerciseError);

  const sessionExerciseRows = (exerciseRows || []) as RawRecord[];
  const alternativesResult = await loadSlotAlternatives(client, text(asRecord(sessionRow).training_slot_id));
  if (alternativesResult.error) return alternativesResult;
  const alternativesByRole = new Map<string, TrainingAlternative[]>();
  for (const alternative of alternativesResult.data) {
    alternativesByRole.set(alternative.roleKey, [...(alternativesByRole.get(alternative.roleKey) || []), alternative]);
  }

  let exercises: TrainingSessionExercise[];
  try {
    exercises = sessionExerciseRows.map((row) => {
      const selectedAlternative = alternativesResult.data.find((alternative) => alternative.id === row.training_slot_exercise_id);
      const exercise = asRecord(row.exercise_library);
      const roleKey = selectedAlternative?.roleKey || "unknown";
      return {
        id: text(row.id),
        selectionRevision: number(row.selection_revision),
        skippedAt: nullableText(row.skipped_at),
        skippedReason: nullableText(row.skipped_reason),
        orderIndex: number(row.order_index),
        roleKey,
        exerciseId: text(row.exercise_id),
        exerciseNameSnapshot: text(row.exercise_name_snapshot),
        loggingUnit: loggingUnit(exercise.logging_unit),
        targetSets: number(row.target_sets),
        repMin: number(row.rep_min),
        repMax: number(row.rep_max),
        rirTarget: number(row.rir_target),
        restSeconds: number(row.rest_seconds),
        progressionIncrementKg: nullableNumber(row.progression_increment_kg),
        prescriptionLabel: nullableText(row.prescription_label),
        executionCue: nullableText(row.execution_cue),
        supersetGroup: nullableText(row.superset_group),
        workingSetPrescriptions: workingSetPrescriptions(row.working_set_prescriptions),
        alternatives: alternativesByRole.get(roleKey) || [],
      };
    });
  } catch (decodeError) {
    return failure(decodeError instanceof Error ? decodeError.message : "The session exercises could not be decoded.");
  }

  const ids = exercises.map((exercise) => exercise.id);
  if (!ids.length) return { data: { session: sessionFromRow(asRecord(sessionRow)), exercises, logs: [] }, error: null };
  const { data: logRows, error: logError } = await client
    .from("training_set_logs")
    .select("id, training_session_exercise_id, set_kind, set_number, load_kg, assistance_kg, reps, rir_actual, notes")
    .in("training_session_exercise_id", ids)
    .order("set_kind")
    .order("set_number");
  if (logError) return databaseFailure(logError);

  return {
    data: {
      session: sessionFromRow(asRecord(sessionRow)),
      exercises,
      logs: ((logRows || []) as RawRecord[]).map(setFromRow),
    },
    error: null,
  };
}

export async function confirmRebuiltSessionSubstitution(
  client: RebuiltTrainingClient,
  sessionExerciseId: string,
  trainingSlotExerciseId: string,
  confirmation: { reason: string; expectedRevision: number; requestId: string; saveAsPreference: boolean },
): Promise<RebuiltDataResult<{ exerciseId: string; exerciseNameSnapshot: string; selectionRevision: number }>> {
  const validationError = validateRebuiltSessionSubstitutionRequest({
    sessionExerciseId,
    trainingSlotExerciseId,
    confirmation,
  });
  if (validationError) return failure(validationError);
  const { data, error } = await client.rpc("confirm_training_session_substitution", {
    p_training_session_exercise_id: sessionExerciseId,
    p_selected_training_slot_exercise_id: trainingSlotExerciseId,
    p_reason: confirmation.reason,
    p_expected_revision: confirmation.expectedRevision,
    p_request_id: confirmation.requestId,
    p_save_as_preference: confirmation.saveAsPreference,
  });
  if (error) return databaseFailure(error);
  const row = asRecord(Array.isArray(data) ? data[0] : data);
  if (!row.id) return failure("The exercise substitution could not be confirmed.");
  return { data: { exerciseId: text(row.exercise_id), exerciseNameSnapshot: text(row.exercise_name_snapshot), selectionRevision: number(row.selection_revision) }, error: null };
}

export async function saveRebuiltSet(
  client: RebuiltTrainingClient,
  sessionExerciseId: string,
  draft: TrainingSetDraft,
): Promise<RebuiltDataResult<TrainingSetLog>> {
  const { data, error } = await client.rpc("save_training_set_log", {
    p_training_session_exercise_id: sessionExerciseId,
    p_set_kind: draft.set_kind,
    p_set_number: draft.set_number,
    p_load_kg: draft.load_kg,
    p_assistance_kg: draft.assistance_kg,
    p_reps: draft.reps,
    p_rir_actual: draft.rir_actual,
    p_notes: draft.notes ?? null,
  });
  if (error) return databaseFailure(error);
  const row = asRecord(Array.isArray(data) ? data[0] : data);
  if (!row.id) return failure("The set could not be saved.");
  return { data: setFromRow(row), error: null };
}

export async function setRebuiltSessionExerciseSkipped(
  client: RebuiltTrainingClient,
  sessionExerciseId: string,
  isSkipped: boolean,
  reason: string | null,
): Promise<RebuiltDataResult<{ skippedAt: string | null; skippedReason: string | null }>> {
  const validationError = validateTrainingSessionExerciseSkip({ isSkipped, reason });
  if (validationError) return failure(validationError);
  const { data, error } = await client.rpc("set_training_session_exercise_skipped", {
    p_training_session_exercise_id: sessionExerciseId,
    p_is_skipped: isSkipped,
    p_reason: isSkipped ? reason?.trim() || null : null,
  });
  if (error) return databaseFailure(error);
  const row = asRecord(Array.isArray(data) ? data[0] : data);
  if (!row.id) return failure("The exercise skip state could not be saved.");
  return { data: { skippedAt: nullableText(row.skipped_at), skippedReason: nullableText(row.skipped_reason) }, error: null };
}

export async function deleteRebuiltSet(
  client: RebuiltTrainingClient,
  trainingSetLogId: string,
): Promise<RebuiltDataResult<true>> {
  const { error } = await client.rpc("delete_training_set_log", { p_training_set_log_id: trainingSetLogId });
  return error ? databaseFailure(error) : { data: true, error: null };
}

export async function completeRebuiltSession(
  client: RebuiltTrainingClient,
  trainingSessionId: string,
): Promise<RebuiltDataResult<{ id: string; completedAt: string }>> {
  const { data, error } = await client.rpc("complete_training_session", { p_training_session_id: trainingSessionId });
  if (error) return databaseFailure(error);
  const row = asRecord(Array.isArray(data) ? data[0] : data);
  if (!row.id || !row.completed_at) return failure("The training session could not be completed.");
  return { data: { id: text(row.id), completedAt: text(row.completed_at) }, error: null };
}

function historyFromRow(row: RawRecord): TrainingHistoryEntry {
  const sets = Array.isArray(row.sets) ? row.sets.map((set) => {
    const value = asRecord(set);
    return {
      set_number: number(value.set_number),
      load_kg: nullableNumber(value.load_kg),
      assistance_kg: nullableNumber(value.assistance_kg),
      reps: number(value.reps),
      rir_actual: nullableNumber(value.rir_actual),
    };
  }) : [];
  return { sessionId: text(row.session_id), completedAt: text(row.completed_at), scheduledFor: text(row.scheduled_for), sets };
}

export async function loadRebuiltExerciseHistory(
  client: RebuiltTrainingClient,
  exerciseId: string,
): Promise<RebuiltDataResult<TrainingHistoryEntry[]>> {
  const { data, error } = await client.rpc("training_exercise_history", { p_exercise_id: exerciseId });
  return error ? databaseFailure(error) : { data: ((data || []) as RawRecord[]).map(historyFromRow), error: null };
}

export async function loadRebuiltPreviousPerformance(
  client: RebuiltTrainingClient,
  exerciseId: string,
): Promise<RebuiltDataResult<TrainingHistoryEntry | null>> {
  const { data, error } = await client.rpc("training_previous_performance", { p_exercise_id: exerciseId });
  if (error) return databaseFailure(error);
  const row = Array.isArray(data) ? data[0] : data;
  return { data: row ? historyFromRow(asRecord(row)) : null, error: null };
}

/**
 * Load the last actual, completed performance for this exact programme slot
 * and exercise. The generic history RPC is exercise-only, so it can mix days.
 * These owner-scoped reads rely on the existing authenticated RLS policies.
 */
export async function loadPreviousPerformanceForTrainingSlot(
  client: RebuiltTrainingClient,
  trainingSlotId: string,
  exerciseId: string,
): Promise<RebuiltDataResult<RebuiltPreviousPerformanceState>> {
  const { data, error } = await client
    .from("training_sessions")
    .select("id, training_slot_id, scheduled_for, completed_at, training_session_exercises!inner(id, exercise_id, skipped_at, training_set_logs!inner(set_kind, set_number, load_kg, assistance_kg, reps, rir_actual))")
    .eq("training_slot_id", trainingSlotId)
    .not("completed_at", "is", null)
    .eq("training_session_exercises.exercise_id", exerciseId)
    .is("training_session_exercises.skipped_at", null)
    .eq("training_session_exercises.training_set_logs.set_kind", "working")
    .order("scheduled_for", { ascending: false })
    .order("completed_at", { ascending: false })
    .limit(1);
  if (error) return databaseFailure(error);
  const sessions = ((data || []) as RawRecord[]).map((row) => {
    const exercises = Array.isArray(row.training_session_exercises) ? row.training_session_exercises.map((value) => {
      const exercise = asRecord(value);
      const sets = Array.isArray(exercise.training_set_logs) ? exercise.training_set_logs.map((setValue) => {
        const set = asRecord(setValue);
        return {
          set_kind: text(set.set_kind) === "working" ? "working" as const : "warmup" as const,
          set_number: number(set.set_number),
          load_kg: nullableNumber(set.load_kg),
          assistance_kg: nullableNumber(set.assistance_kg),
          reps: number(set.reps),
          rir_actual: nullableNumber(set.rir_actual),
        };
      }) : [];
      return { exerciseId: text(exercise.exercise_id), skippedAt: nullableText(exercise.skipped_at), sets };
    }) : [];
    return {
      sessionId: text(row.id),
      trainingSlotId: text(row.training_slot_id),
      scheduledFor: text(row.scheduled_for),
      completedAt: text(row.completed_at),
      exercises,
    };
  });
  const selected = selectPreviousComparablePerformance(sessions, trainingSlotId, exerciseId);
  if (!selected) return { data: { status: "none" }, error: null };
  if (selected.status === "ambiguous") return {
    data: { status: "ambiguous", message: "Multiple completed exercise records match this workout and exercise. Use the programmed baseline; no history-based progression is shown." },
    error: null,
  };
  return { data: { status: "available", performance: selected.performance }, error: null };
}

/**
 * The multi-session counterpart to loadPreviousPerformanceForTrainingSlot.
 * Returns the same RebuiltPreviousPerformance shape (so element [0] can
 * still drive the existing single-performance "previous performance"
 * display) but as an array of the most recent matching sessions, newest
 * first — progression rules 5 (two sessions below the bottom of the range)
 * and 6 (a three-session plateau) need 2-3 recent completed sessions, not
 * just the latest one. A deload-week session is excluded here, at the
 * loader, so the coaching engine never sees it as progression history — the
 * week after a deload compares against the last normal training week, not
 * the deload week's reduced-set, fixed-RIR numbers.
 */
export async function loadRecentPerformancesForTrainingSlot(
  client: RebuiltTrainingClient,
  trainingSlotId: string,
  exerciseId: string,
  options: { limit?: number; programmeStartDate?: string | null; cycleRestart?: { restartDate: string; restartWeek: number } | null } = {},
): Promise<RebuiltDataResult<RebuiltPreviousPerformance[]>> {
  const limit = options.limit ?? 6;
  // Deload exclusion needs enough raw sessions behind it that excluding a
  // deload-week session still leaves `limit` usable ones; fetch extra.
  const { data, error } = await client
    .from("training_sessions")
    .select("id, training_slot_id, scheduled_for, completed_at, training_session_exercises!inner(id, exercise_id, skipped_at, training_set_logs!inner(set_kind, set_number, load_kg, assistance_kg, reps, rir_actual))")
    .eq("training_slot_id", trainingSlotId)
    .not("completed_at", "is", null)
    .eq("training_session_exercises.exercise_id", exerciseId)
    .is("training_session_exercises.skipped_at", null)
    .eq("training_session_exercises.training_set_logs.set_kind", "working")
    .order("scheduled_for", { ascending: false })
    .order("completed_at", { ascending: false })
    .limit(limit + 6);
  if (error) return databaseFailure(error);
  const sessions = ((data || []) as RawRecord[]).map((row) => {
    const exercises = Array.isArray(row.training_session_exercises) ? row.training_session_exercises.map((value) => {
      const exercise = asRecord(value);
      const sets = Array.isArray(exercise.training_set_logs) ? exercise.training_set_logs.map((setValue) => {
        const set = asRecord(setValue);
        return {
          set_kind: text(set.set_kind) === "working" ? "working" as const : "warmup" as const,
          set_number: number(set.set_number),
          load_kg: nullableNumber(set.load_kg),
          assistance_kg: nullableNumber(set.assistance_kg),
          reps: number(set.reps),
          rir_actual: nullableNumber(set.rir_actual),
        };
      }) : [];
      return { exerciseId: text(exercise.exercise_id), skippedAt: nullableText(exercise.skipped_at), sets };
    }) : [];
    return {
      sessionId: text(row.id),
      trainingSlotId: text(row.training_slot_id),
      scheduledFor: text(row.scheduled_for),
      completedAt: text(row.completed_at),
      exercises,
    };
  });
  const { performances } = selectRecentComparablePerformances(sessions, trainingSlotId, exerciseId, limit + 6);
  const nonDeload = options.programmeStartDate
    ? performances.filter((performance) => !isDeloadWeek(resolveProgrammeWeek(options.programmeStartDate!, performance.scheduledFor, options.cycleRestart ?? null).weekNumber))
    : performances;
  return { data: nonDeload.slice(0, limit), error: null };
}

/**
 * Completed sessions with their working sets, newest first: the single source
 * for records, trends, consistency and recent activity. 300 sessions is over a
 * year of five-day training.
 */
export async function loadCompletedTrainingLog(client: RebuiltTrainingClient): Promise<RebuiltDataResult<LoggedSession[]>> {
  const { data, error } = await client
    .from("training_sessions")
    .select("id, training_slot_id, scheduled_for, occurred_on, training_program_slots(name), training_session_exercises(exercise_id, exercise_name_snapshot, training_set_logs(set_kind, set_number, load_kg, assistance_kg, reps))")
    .not("completed_at", "is", null)
    .order("scheduled_for", { ascending: false })
    .limit(300);
  if (error) return databaseFailure(error);
  return {
    data: ((data || []) as RawRecord[]).map((row) => {
      const slot = Array.isArray(row.training_program_slots) ? row.training_program_slots[0] : row.training_program_slots;
      return {
        id: text(row.id),
        slotId: text(row.training_slot_id),
        slotName: slot ? text(asRecord(slot).name) : "",
        date: text(row.occurred_on) || text(row.scheduled_for),
        exercises: ((row.training_session_exercises || []) as RawRecord[]).map((exercise) => ({
          exerciseId: text(exercise.exercise_id),
          name: text(exercise.exercise_name_snapshot),
          sets: ((exercise.training_set_logs || []) as RawRecord[])
            .filter((set) => set.set_kind === "working")
            .map((set) => ({ setNumber: number(set.set_number), loadKg: nullableNumber(set.load_kg), assistanceKg: nullableNumber(set.assistance_kg), reps: number(set.reps) })),
        })),
      };
    }),
    error: null,
  };
}

export async function loadRebuiltPersonalRecords(client: RebuiltTrainingClient): Promise<RebuiltDataResult<TrainingPersonalRecord[]>> {
  const { data, error } = await client.rpc("training_personal_records");
  if (error) return databaseFailure(error);
  try {
    return {
      data: ((data || []) as RawRecord[]).map((row) => ({
        exerciseId: text(row.exercise_id),
        exerciseName: text(row.exercise_name),
        loggingUnit: loggingUnit(row.logging_unit),
        heaviestLoadKg: nullableNumber(row.heaviest_load_kg),
        mostReps: nullableNumber(row.most_reps),
        bestEstimated1Rm: nullableNumber(row.best_estimated_1rm),
        lowestAssistanceKg: nullableNumber(row.lowest_assistance_kg),
      })),
      error: null,
    };
  } catch (decodeError) {
    return failure(decodeError instanceof Error ? decodeError.message : "Personal records could not be decoded.");
  }
}

export async function loadRebuiltMuscleVolume(
  client: RebuiltTrainingClient,
  from: string | null,
  to: string | null,
): Promise<RebuiltDataResult<TrainingMuscleVolume[]>> {
  const { data, error } = await client.rpc("training_muscle_volume", { p_from: from, p_to: to });
  if (error) return databaseFailure(error);
  return {
    data: ((data || []) as RawRecord[]).map((row) => ({
      muscleName: text(row.muscle_name),
      contribution: text(row.contribution) === "secondary" ? "secondary" : "primary",
      workingSets: number(row.working_sets),
      creditedSets: number(row.credited_sets),
      externalLoadVolume: number(row.external_load_volume),
      completedSessions: number(row.completed_sessions),
    })),
    error: null,
  };
}

export async function loadRebuiltCompletedSessions(
  client: RebuiltTrainingClient,
  from: string | null,
  to: string | null,
): Promise<RebuiltDataResult<CompletedTrainingSession[]>> {
  const { data, error } = await client.rpc("training_completed_sessions", { p_from: from, p_to: to });
  if (error) return databaseFailure(error);
  return {
    data: ((data || []) as RawRecord[]).map((row) => ({
      sessionId: text(row.session_id),
      trainingSlotId: text(row.training_slot_id),
      completedAt: text(row.completed_at),
      scheduledFor: text(row.scheduled_for),
    })),
    error: null,
  };
}

export async function loadBodyweightTrend(
  client: RebuiltTrainingClient,
  limit = 100,
): Promise<RebuiltDataResult<BodyweightTrendPoint[]>> {
  const { data, error } = await client
    .from("bodyweight_logs")
    .select("weight, recorded_at")
    .order("recorded_at", { ascending: true })
    .limit(limit);
  if (error) return databaseFailure(error);
  return {
    data: ((data || []) as RawRecord[]).flatMap((row) => {
      const weightKg = nullableNumber(row.weight);
      const recordedAt = text(row.recorded_at);
      return weightKg === null || !recordedAt ? [] : [{ weightKg, recordedAt }];
    }),
    error: null,
  };
}

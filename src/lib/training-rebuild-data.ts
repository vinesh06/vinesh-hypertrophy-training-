import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  BodyweightTrendPoint,
  CompletedTrainingSession,
  HistoricalTrainingSessionResult,
  HistoricalTrainingSessionSubmission,
  RebuiltTrainingProgram,
  RebuiltTrainingSession,
  RebuiltTrainingSlot,
  TrainingAlternative,
  TrainingHistoryEntry,
  TrainingLoggingUnit,
  TrainingMuscleVolume,
  TrainingPersonalRecord,
  TrainingSessionExercise,
  TrainingSetDraft,
  TrainingSetLog,
} from "./training-rebuild-types";
import { historicalWorkoutPayload, validateHistoricalWorkoutSubmission } from "./historical-workout-logic.mjs";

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
    exercise: {
      id: text(row.exercise_id),
      displayName: text(exercise.display_name),
      description: nullableText(exercise.description),
      loggingUnit: loggingUnit(exercise.logging_unit),
      equipment: Array.isArray(exercise.equipment) ? exercise.equipment.filter((item): item is string => typeof item === "string") : [],
    },
  };
}

export async function loadActiveRebuiltProgram(
  client: RebuiltTrainingClient,
): Promise<RebuiltDataResult<{ program: RebuiltTrainingProgram; slots: RebuiltTrainingSlot[] }>> {
  const { data: programRow, error: programError } = await client
    .from("training_programs")
    .select("id, name, start_date")
    .eq("is_active", true)
    .maybeSingle();
  if (programError) return databaseFailure(programError);
  if (!programRow) return failure("No active rebuilt programme is installed.");

  const program = asRecord(programRow);
  const { data: slotRows, error: slotError } = await client
    .from("training_program_slots")
    .select("id, program_id, weekday, name, training_intent, order_index")
    .eq("program_id", program.id)
    .order("weekday")
    .order("order_index");
  if (slotError) return databaseFailure(slotError);

  return {
    data: {
      program: { id: text(program.id), name: text(program.name), startDate: text(program.start_date) },
      slots: ((slotRows || []) as RawRecord[]).map((slot) => ({
        id: text(slot.id),
        programId: text(slot.program_id),
        weekday: number(slot.weekday),
        name: text(slot.name),
        trainingIntent: text(slot.training_intent),
        orderIndex: number(slot.order_index),
      })),
    },
    error: null,
  };
}

export async function loadSlotAlternatives(
  client: RebuiltTrainingClient,
  trainingSlotId: string,
): Promise<RebuiltDataResult<TrainingAlternative[]>> {
  const { data, error } = await client
    .from("training_slot_exercises")
    .select("id, role_key, is_default, exercise_id, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, exercise_library(id, display_name, description, logging_unit, equipment)")
    .eq("training_slot_id", trainingSlotId)
    .order("order_index")
    .order("is_default", { ascending: false });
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

  const { data: exerciseRows, error: exerciseError } = await client
    .from("training_session_exercises")
    .select("id, training_slot_exercise_id, exercise_id, exercise_name_snapshot, selection_revision, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, exercise_library!exercise_id(logging_unit)")
    .eq("training_session_id", sessionId)
    .order("order_index");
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
    .select("id, training_session_exercise_id, set_kind, set_number, load_kg, assistance_kg, reps, rir_actual")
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
    p_notes: null,
  });
  if (error) return databaseFailure(error);
  const row = asRecord(Array.isArray(data) ? data[0] : data);
  if (!row.id) return failure("The set could not be saved.");
  return { data: setFromRow(row), error: null };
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

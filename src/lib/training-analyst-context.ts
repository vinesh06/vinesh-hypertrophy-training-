import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSlotAlternatives, loadV2RebuiltProgram, v2ProgrammeSelectionMessage } from "./training-rebuild-data";
import { recommendProgression, suggestSubstitutes, summarizeMuscleCredit } from "./training-coach.mjs";
import { localDateKey, localDayOfWeek, localWeekStart, addDaysToDateKey } from "./training-calendar";
import type { TrainingAlternative, TrainingWorkingSetPrescription } from "./training-rebuild-types";

type WorkingSet = { set_number: number; set_kind: string; load_kg: number | null; assistance_kg: number | null; reps: number; rir_actual: number | null };
type SessionExercise = {
  id: string; exercise_id: string; training_slot_exercise_id: string; exercise_name_snapshot: string;
  target_sets: number; rep_min: number; rep_max: number; rir_target: number; rest_seconds: number;
  progression_increment_kg: number | null; working_set_prescriptions: TrainingWorkingSetPrescription[] | null; training_set_logs: WorkingSet[] | null;
};
type Session = { id: string; training_slot_id: string; scheduled_for: string; occurred_on: string | null; completed_at: string | null; training_session_exercises: SessionExercise[] | null };
type MuscleMapping = { exercise_id: string; muscle_name: string; contribution: string; volume_credit: number };
export type AnalystTarget = ReturnType<typeof recommendProgression> & { exerciseName: string; slotName: string; loggingUnit: string };
export type AnalystEvidence = {
  source: "rebuilt" | "legacy";
  program: { name: string; startDate?: string } | null;
  week: { from: string; to: string; completed: number; planned: number; timeZone: string };
  schedule: { weekday: number; name: string }[];
  targets: AnalystTarget[];
  substitutions: { exerciseName: string; roleKey: string; candidates: { id: string; exerciseName: string; equipment: string[]; targetSets: number; repMin: number; repMax: number; coaching: AnalystTarget }[]; clarification: string | null }[];
  bodyweight: { current: number; previous: number | null; recordedAt: string } | null;
  muscles: { muscle: string; directSets: number; secondaryCredit: number }[];
  actualHistory: { sessionId: string; occurredOn: string; exercises: { exerciseId: string; name: string; selectedOptionId: string; workingSets: WorkingSet[] }[] }[];
  limitations: string[];
  legacySummary?: unknown;
};

/** Trusted userId comes only from auth.getUser(). Reads are explicit ownership + RLS. */
export async function loadAnalystEvidence(
  client: SupabaseClient,
  userId: string,
  rebuiltEnabled: boolean,
  timeZone: string,
  input: { sessionId?: string; exerciseId?: string; availableEquipment?: string[] } = {},
  now = new Date(),
): Promise<AnalystEvidence> {
  const from = localWeekStart(timeZone, now);
  const to = addDaysToDateKey(from, 6);
  const weights = await client.from("bodyweight_logs").select("weight, recorded_at").eq("user_id", userId).order("recorded_at", { ascending: false }).limit(2);
  if (weights.error) throw new Error("Training evidence is unavailable.");
  const bodyweight = weights.data?.[0] ? { current: Number(weights.data[0].weight), previous: weights.data[1] ? Number(weights.data[1].weight) : null, recordedAt: weights.data[0].recorded_at as string } : null;
  const base: AnalystEvidence = {
    source: rebuiltEnabled ? "rebuilt" : "legacy", program: null,
    week: { from, to, completed: 0, planned: 0, timeZone }, schedule: [], targets: [], substitutions: [], bodyweight, muscles: [], actualHistory: [], limitations: [],
  };
  if (!rebuiltEnabled) {
    if (input.sessionId || input.exerciseId) throw new Error("Rebuilt workout coaching is not enabled.");
    const [program, sessions, records] = await Promise.all([
      client.from("programs").select("name, workout_days(day_of_week, name)").eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      client.from("workout_sessions").select("completed_at").eq("user_id", userId).not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(100),
      client.rpc("analytics_personal_records"),
    ]);
    if (program.error || sessions.error || records.error) throw new Error("Training evidence is unavailable.");
    const schedule = (program.data?.workout_days || []).filter((day) => day.name !== "REST").map((day) => ({ weekday: day.day_of_week, name: day.name }));
    return { ...base, program: program.data ? { name: program.data.name } : null, schedule,
      week: { ...base.week, planned: schedule.length, completed: (sessions.data || []).filter((session) => { const date = localDateKey(timeZone, new Date(session.completed_at)); return date >= from && date <= to; }).length },
      legacySummary: { records: (records.data || []).slice(0, 8) },
      limitations: ["Legacy aggregates only: no rebuilt or cross-catalogue performance comparison.", "Legacy completion count is limited to the latest 100 completed sessions.", "No exercise-level next-session targets without rebuilt prescription and actual-exercise history."] };
  }
  const programme = await loadV2RebuiltProgram(client);
  if (programme.error) {
    throw new Error("Training evidence is unavailable.");
  }
  if (programme.data.kind !== "active") return { ...base, limitations: [v2ProgrammeSelectionMessage(programme.data)] };
  const { program, slots } = programme.data;
  const options = await Promise.all(slots.map(async (slot) => {
    const result = await loadSlotAlternatives(client, slot.id);
    if (result.error) throw new Error("Training alternatives are unavailable.");
    return { slot, alternatives: result.data };
  }));
  const sessionSelect = "id, training_slot_id, scheduled_for, occurred_on, completed_at, training_session_exercises(id, exercise_id, training_slot_exercise_id, exercise_name_snapshot, target_sets, rep_min, rep_max, rir_target, rest_seconds, progression_increment_kg, working_set_prescriptions, training_set_logs(set_kind, set_number, load_kg, assistance_kg, reps, rir_actual))";
  const [completedResult, activeResult, libraryResult, mappingsResult, weekCount] = await Promise.all([
    client.from("training_sessions").select(sessionSelect).eq("user_id", userId).not("completed_at", "is", null).order("scheduled_for", { ascending: false }).order("completed_at", { ascending: false }).limit(24)
      .limit(24, { referencedTable: "training_session_exercises" }).limit(36, { referencedTable: "training_session_exercises.training_set_logs" }),
    input.sessionId
      ? client.from("training_sessions").select(sessionSelect).eq("user_id", userId).eq("id", input.sessionId).is("completed_at", null).limit(24, { referencedTable: "training_session_exercises" }).limit(36, { referencedTable: "training_session_exercises.training_set_logs" }).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    client.from("exercise_library").select("id, logging_unit").limit(200),
    client.from("exercise_library_muscles").select("exercise_id, muscle_name, contribution, volume_credit").limit(400),
    // scheduled_for is the occurrence-date fallback for existing sessions and
    // is set equal to occurred_on for new historical sessions. Filter by date,
    // not by the audit timestamp.
    client.from("training_sessions").select("scheduled_for, occurred_on, completed_at").eq("user_id", userId).not("completed_at", "is", null)
      .gte("scheduled_for", from).lte("scheduled_for", to).limit(200),
  ]);
  if (completedResult.error || activeResult.error || libraryResult.error || mappingsResult.error || weekCount.error) throw new Error("Training evidence is unavailable.");
  if (input.sessionId && !activeResult.data) throw new Error("This active workout is unavailable to your account.");
  const active = activeResult.data as unknown as Session | null;
  const completed = (completedResult.data || []) as unknown as Session[];
  const units = new Map((libraryResult.data || []).map((row) => [row.id, row.logging_unit]));
  const allOptions = options.flatMap((plan) => plan.alternatives);
  if (input.exerciseId && !allOptions.some((option) => option.exercise.id === input.exerciseId) && !active?.training_session_exercises?.some((exercise) => exercise.exercise_id === input.exerciseId)) throw new Error("This exercise is not part of your programme.");
  const occurrenceDate = (session: Pick<Session, "occurred_on" | "scheduled_for">) => session.occurred_on || session.scheduled_for;
  const history = completed.flatMap((session) => (session.training_session_exercises || []).map((exercise) => ({ exerciseId: exercise.exercise_id, occurredOn: occurrenceDate(session), sets: (exercise.training_set_logs || []).filter((set) => set.set_kind === "working") })));
  const weekday = localDayOfWeek(timeZone, now);
  const nextSlot = [...slots].sort((left, right) => ((left.weekday - weekday + 7) % 7) - ((right.weekday - weekday + 7) % 7))[0];
  const selectedPlan = options.find((plan) => plan.slot.id === (active?.training_slot_id || nextSlot?.id));
  const coachingFor = (option: TrainingAlternative, slotName: string): AnalystTarget => ({
    ...recommendProgression({ exerciseId: option.exercise.id, loggingUnit: option.exercise.loggingUnit, targetSets: option.targetSets, repMin: option.repMin, repMax: option.repMax, rirTarget: option.rirTarget, progressionIncrementKg: option.progressionIncrementKg, workingSetPrescriptions: option.workingSetPrescriptions }, history),
    exerciseName: option.exercise.displayName, slotName, loggingUnit: option.exercise.loggingUnit,
  });
  const targets: AnalystTarget[] = input.exerciseId
    ? options.flatMap((plan) => plan.alternatives.filter((option) => option.exercise.id === input.exerciseId).map((option) => coachingFor(option, plan.slot.name))).slice(0, 4)
    : active ? (active.training_session_exercises || []).map((exercise) => ({
      ...recommendProgression({ exerciseId: exercise.exercise_id, loggingUnit: units.get(exercise.exercise_id) || "unknown", targetSets: exercise.target_sets, repMin: exercise.rep_min, repMax: exercise.rep_max, rirTarget: Number(exercise.rir_target), progressionIncrementKg: exercise.progression_increment_kg === null ? null : Number(exercise.progression_increment_kg), workingSetPrescriptions: exercise.working_set_prescriptions || [] }, history),
      exerciseName: exercise.exercise_name_snapshot, slotName: selectedPlan?.slot.name || "Active session", loggingUnit: units.get(exercise.exercise_id) || "unknown",
    })) : (selectedPlan?.alternatives || []).filter((option) => option.isDefault).map((option) => coachingFor(option, selectedPlan!.slot.name));
  const substitutions = (selectedPlan?.alternatives || []).filter((option) => input.exerciseId ? option.exercise.id === input.exerciseId : active ? active.training_session_exercises?.some((exercise) => exercise.training_slot_exercise_id === option.id) : option.isDefault).map((option) => {
    const suggestions = suggestSubstitutes(selectedPlan!.alternatives, option.roleKey, option.exercise.id, input.availableEquipment || []);
    return { exerciseName: option.exercise.displayName, roleKey: option.roleKey, clarification: suggestions.clarification,
      candidates: suggestions.candidates.map((candidate) => ({ id: candidate.id, exerciseName: candidate.exercise.displayName, equipment: candidate.exercise.equipment, targetSets: candidate.targetSets, repMin: candidate.repMin, repMax: candidate.repMax, coaching: coachingFor(candidate, selectedPlan!.slot.name) })) };
  });
  const weeklyHistory = history.filter((entry) => entry.occurredOn >= from && entry.occurredOn <= to);
  const muscles = summarizeMuscleCredit(weeklyHistory, (mappingsResult.data || []) as MuscleMapping[]);
  return { ...base, program, schedule: slots.map((slot) => ({ weekday: slot.weekday, name: slot.name })),
    week: { ...base.week, planned: slots.length, completed: (weekCount.data || []).filter((session) => { const date = session.occurred_on || session.scheduled_for; return date >= from && date <= to; }).length },
    targets, substitutions, muscles,
    actualHistory: completed.slice(0, 8).map((session) => ({ sessionId: session.id, occurredOn: occurrenceDate(session), exercises: (session.training_session_exercises || []).map((exercise) => ({ exerciseId: exercise.exercise_id, name: exercise.exercise_name_snapshot, selectedOptionId: exercise.training_slot_exercise_id, workingSets: (exercise.training_set_logs || []).filter((set) => set.set_kind === "working") })) })),
    limitations: ["History and muscle credit sample: latest 24 completed sessions, up to 24 exercises and 36 logged sets per exercise. Incomplete samples cannot establish a plateau.", "Weekly completion sample capped at 200 sessions; direct/secondary muscle credit comes from this completed-session sample.", "No original-prescription snapshot, substitution reason or saved preference exists. Actual exercise is known; original selection cannot be reconstructed reliably.", "No weighted pull-ups; seated calf raise equipment is unavailable. Do not suggest either.", "Loads are exercise-specific; machine and free-weight numbers are not interchangeable.", "No measured technique, fatigue, recovery or equipment increments beyond configured prescription."] };
}

import { validateTrainingSetDraft } from "./training-rebuild-logic.mjs";

const dateKeyPattern = /^\d{4}-\d{2}-\d{2}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateHistoricalOccurrenceDate(occurredOn, malaysiaToday) {
  if (typeof occurredOn !== "string" || !dateKeyPattern.test(occurredOn))
    return "Choose the completed workout date.";
  if (typeof malaysiaToday !== "string" || !dateKeyPattern.test(malaysiaToday))
    return "Historical date validation is temporarily unavailable.";
  if (occurredOn >= malaysiaToday)
    return "Choose a date before today in Malaysia time.";
  return null;
}

/**
 * Produces the exact JSON shape accepted by record_completed_training_session.
 * The database remains authoritative for ownership, allowed options and set
 * semantics; this prevents avoidable requests and keeps retry payloads stable.
 */
export function validateHistoricalWorkoutSubmission(submission, malaysiaToday) {
  if (!submission || typeof submission !== "object") return "Review the historical workout before saving.";
  if (typeof submission.trainingSlotId !== "string" || !uuidPattern.test(submission.trainingSlotId))
    return "Choose a programme workout.";
  if (typeof submission.requestId !== "string" || !uuidPattern.test(submission.requestId))
    return "Could not prepare a safe historical workout request. Please try again.";
  const dateError = validateHistoricalOccurrenceDate(submission.occurredOn, malaysiaToday);
  if (dateError) return dateError;
  if (!Array.isArray(submission.exercises) || submission.exercises.length < 1 || submission.exercises.length > 30)
    return "Add between one and thirty performed exercises.";

  const seenOptions = new Set();
  let totalSets = 0;
  for (const exercise of submission.exercises) {
    if (!exercise || typeof exercise.trainingSlotExerciseId !== "string" || !uuidPattern.test(exercise.trainingSlotExerciseId))
      return "Each performed exercise must be selected from this programme.";
    if (seenOptions.has(exercise.trainingSlotExerciseId)) return "Record each programme exercise only once.";
    seenOptions.add(exercise.trainingSlotExerciseId);
    if (!Array.isArray(exercise.sets) || exercise.sets.length < 1)
      return "Each selected exercise needs at least one completed set.";
    const setNumbers = new Set();
    for (const set of exercise.sets) {
      const setError = validateTrainingSetDraft(exercise.loggingUnit, set);
      if (setError) return setError;
      const numberKey = `${set.set_kind}:${set.set_number}`;
      if (setNumbers.has(numberKey)) return "Each set number can be used once per set type.";
      setNumbers.add(numberKey);
      totalSets += 1;
    }
  }
  if (totalSets > 180) return "Reduce the historical workout to 180 sets or fewer.";
  return null;
}

export function historicalWorkoutPayload(submission) {
  return submission.exercises.map((exercise) => ({
    training_slot_exercise_id: exercise.trainingSlotExerciseId,
    sets: exercise.sets.map((set) => ({
      set_kind: set.set_kind,
      set_number: set.set_number,
      load_kg: set.load_kg,
      assistance_kg: set.assistance_kg,
      reps: set.reps,
      rir_actual: set.rir_actual,
      notes: typeof set.notes === "string" && set.notes.trim() ? set.notes.trim() : null,
    })),
  }));
}

export function historicalSubmissionFingerprint(submission) {
  return JSON.stringify({
    trainingSlotId: submission.trainingSlotId,
    occurredOn: submission.occurredOn,
    exercises: historicalWorkoutPayload(submission),
  });
}

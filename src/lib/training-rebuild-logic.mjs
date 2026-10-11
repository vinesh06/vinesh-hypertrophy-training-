export const loggingUnits = [
  "external_load_kg",
  "bodyweight",
  "assistance_kg",
];

/**
 * Validates a set before it reaches the `training_set_logs` adapter. Database
 * triggers in migration 0010 remain the source of truth; this only gives the
 * athlete immediate, useful feedback.
 */
export function validateTrainingSetDraft(loggingUnit, draft) {
  if (!loggingUnits.includes(loggingUnit)) return "Unknown exercise logging type.";
  if (!["warmup", "working"].includes(draft.set_kind)) return "Choose warm-up or working set.";
  if (!Number.isInteger(draft.set_number) || draft.set_number < 1 || draft.set_number > 30)
    return "Use a valid set number.";
  if (!Number.isInteger(draft.reps) || draft.reps < 1 || draft.reps > 200)
    return "Enter between 1 and 200 reps.";
  if (draft.rir_actual !== null && (!Number.isFinite(draft.rir_actual) || draft.rir_actual < 0 || draft.rir_actual > 10))
    return "RIR must be between 0 and 10.";

  if (loggingUnit === "external_load_kg") {
    if (!Number.isFinite(draft.load_kg) || draft.load_kg < 0 || draft.load_kg > 2000)
      return "Enter a valid load in kg.";
    if (draft.assistance_kg !== null) return "External-load exercises cannot use assistance.";
  }
  if (loggingUnit === "bodyweight" && (draft.load_kg !== null || draft.assistance_kg !== null))
    return "Bodyweight exercises do not use load or assistance.";
  if (loggingUnit === "assistance_kg") {
    if (!Number.isFinite(draft.assistance_kg) || draft.assistance_kg < 0 || draft.assistance_kg > 500)
      return "Enter valid machine assistance in kg.";
    if (draft.load_kg !== null) return "Assisted exercises cannot use an external load.";
  }
  return null;
}

export function partitionTrainingSets(sets) {
  const ordered = [...sets].sort((left, right) => left.set_number - right.set_number);
  return {
    warmups: ordered.filter((set) => set.set_kind === "warmup"),
    working: ordered.filter((set) => set.set_kind === "working"),
  };
}

export function isWorkingPrescriptionComplete(sets, targetSets) {
  return partitionTrainingSets(sets).working.length >= targetSets;
}

export function pickSlotAlternative(alternatives, selectedId) {
  return (
    alternatives.find((alternative) => alternative.id === selectedId) ||
    alternatives.find((alternative) => alternative.is_default) ||
    alternatives[0] ||
    null
  );
}

/**
 * The rebuilt programme owns its weekly schedule through persisted weekday
 * values (Sunday = 0 through Saturday = 6). A missing weekday is a rest day;
 * callers must never fall back to the first programme slot.
 */
export function resolveScheduledTrainingSlot(slots, weekday) {
  return slots.find((slot) => slot.weekday === weekday) || null;
}

/**
 * Present a training week Monday through Sunday while preserving the schedule
 * stored on programme slots. A missing persisted weekday is intentionally a
 * rest day, not a fallback to any other training slot.
 */
export function buildRebuiltTrainingWeek(slots) {
  const displayDays = [
    { weekday: 1, label: "Monday" },
    { weekday: 2, label: "Tuesday" },
    { weekday: 3, label: "Wednesday" },
    { weekday: 4, label: "Thursday" },
    { weekday: 5, label: "Friday" },
    { weekday: 6, label: "Saturday" },
    { weekday: 0, label: "Sunday" },
  ];
  return displayDays.map(({ weekday, label }) => ({
    weekday,
    label,
    slot: resolveScheduledTrainingSlot(slots, weekday),
  }));
}

/**
 * Keep the programme role and prescription intact while recording the
 * alternative actually performed for this session. The database trigger is
 * still authoritative; this keeps the optimistic workout UI honest.
 */
export function applyTrainingAlternative(sessionExercise, alternative) {
  return {
    ...sessionExercise,
    exerciseId: alternative.exercise.id,
    exerciseNameSnapshot: alternative.exercise.displayName,
    loggingUnit: alternative.exercise.loggingUnit,
    targetSets: alternative.targetSets,
    repMin: alternative.repMin,
    repMax: alternative.repMax,
    rirTarget: alternative.rirTarget,
    restSeconds: alternative.restSeconds,
    progressionIncrementKg: alternative.progressionIncrementKg,
  };
}

/** Client-side feedback only. The confirmation RPC remains authoritative. */
export function validateSubstitutionConfirmation(confirmation) {
  if (!confirmation || typeof confirmation !== "object") return "Confirm the substitution details.";
  if (typeof confirmation.reason !== "string" || confirmation.reason.trim().length < 1 || confirmation.reason.trim().length > 400)
    return "Add a substitution reason between 1 and 400 characters.";
  if (!Number.isInteger(confirmation.expectedRevision) || confirmation.expectedRevision < 0)
    return "This exercise changed. Refresh the workout before confirming.";
  if (typeof confirmation.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(confirmation.requestId))
    return "Could not prepare a safe substitution request. Please try again.";
  if (typeof confirmation.saveAsPreference !== "boolean") return "Choose whether to save this preference.";
  return null;
}

export function formatTrainingSet(set, loggingUnit) {
  const effort = set.rir_actual === null ? "" : ` · ${set.rir_actual} RIR`;
  if (loggingUnit === "bodyweight") return `Bodyweight × ${set.reps}${effort}`;
  if (loggingUnit === "assistance_kg") return `${set.assistance_kg} kg assistance × ${set.reps}${effort}`;
  return `${set.load_kg} kg × ${set.reps}${effort}`;
}

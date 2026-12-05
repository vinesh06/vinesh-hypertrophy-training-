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

/** A skipped exercise resolves the session checklist without becoming training data. */
export function isTrainingSessionExerciseResolved(exercise, sets) {
  return Boolean(exercise?.skippedAt) || isWorkingPrescriptionComplete(sets, exercise?.targetSets || 0);
}

/** Client-side feedback only. The authenticated skip RPC remains authoritative. */
export function validateTrainingSessionExerciseSkip({ isSkipped, reason }) {
  if (typeof isSkipped !== "boolean") return "Choose whether to skip this exercise.";
  if (isSkipped && typeof reason !== "string") return "Enter a valid skip reason or leave it blank.";
  if (typeof reason === "string" && reason.trim().length > 400) return "Keep the skip reason to 400 characters or fewer.";
  if (!isSkipped && reason !== null && reason !== undefined && reason !== "") return "A reason can only be saved when skipping an exercise.";
  return null;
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

/** Select only a completed, non-skipped actual performance for this workout slot and exercise. */
export function selectPreviousComparablePerformance(sessions, trainingSlotId, exerciseId) {
  const latest = (sessions || [])
    .filter((session) => session?.trainingSlotId === trainingSlotId && Boolean(session?.completedAt))
    .map((session) => {
      const matchingExercises = (session.exercises || [])
        .filter((item) => item?.exerciseId === exerciseId && !item?.skippedAt)
        .map((exercise) => ({
          ...exercise,
          sets: (exercise.sets || [])
            .filter((set) => set?.set_kind === "working")
            .sort((left, right) => left.set_number - right.set_number),
        }))
        .filter((exercise) => exercise.sets.length > 0);
      if (!matchingExercises.length) return null;
      if (matchingExercises.length > 1) {
        return { status: "ambiguous", sessionId: session.sessionId, scheduledFor: session.scheduledFor, completedAt: session.completedAt };
      }
      return {
        status: "available",
        sessionId: session.sessionId,
        scheduledFor: session.scheduledFor,
        completedAt: session.completedAt,
        exerciseId,
        sets: matchingExercises[0].sets,
      };
    })
    .filter(Boolean)
    .sort((left, right) => right.scheduledFor.localeCompare(left.scheduledFor) || right.completedAt.localeCompare(left.completedAt))[0] || null;
  if (!latest || latest.status === "ambiguous") return latest;
  return {
    status: "available",
    performance: {
      sessionId: latest.sessionId,
      scheduledFor: latest.scheduledFor,
      completedAt: latest.completedAt,
      exerciseId: latest.exerciseId,
      sets: latest.sets,
    },
  };
}

/**
 * The multi-session counterpart to selectPreviousComparablePerformance,
 * needed for progression rules that compare 2-3 recent sessions (a
 * below-the-bottom-of-the-range rebuild dropping load, or a three-session
 * plateau), not just the single latest one. Same ownership/exercise/working-
 * set scoping; an ambiguous session (more than one matching, non-skipped
 * session exercise) is dropped rather than guessed at, exactly as the single-
 * performance selector already refuses to guess. Returns performances in the
 * same `{sessionId, scheduledFor, completedAt, exerciseId, sets}` shape as
 * selectPreviousComparablePerformance's "available" result, newest first,
 * capped at `limit`.
 *
 * @returns {{ performances: { sessionId: string, scheduledFor: string, completedAt: string, exerciseId: string, sets: { set_kind: "warmup" | "working", set_number: number, load_kg: number | null, assistance_kg: number | null, reps: number, rir_actual: number | null }[] }[], ambiguousCount: number }}
 */
export function selectRecentComparablePerformances(sessions, trainingSlotId, exerciseId, limit = 6) {
  const resolved = (sessions || [])
    .filter((session) => session?.trainingSlotId === trainingSlotId && Boolean(session?.completedAt))
    .map((session) => {
      const matchingExercises = (session.exercises || [])
        .filter((item) => item?.exerciseId === exerciseId && !item?.skippedAt)
        .map((exercise) => ({
          ...exercise,
          sets: (exercise.sets || [])
            .filter((set) => set?.set_kind === "working")
            .sort((left, right) => left.set_number - right.set_number),
        }))
        .filter((exercise) => exercise.sets.length > 0);
      if (!matchingExercises.length) return null;
      if (matchingExercises.length > 1) return { ambiguous: true, sessionId: session.sessionId, scheduledFor: session.scheduledFor, completedAt: session.completedAt };
      return { ambiguous: false, sessionId: session.sessionId, scheduledFor: session.scheduledFor, completedAt: session.completedAt, sets: matchingExercises[0].sets };
    })
    .filter(Boolean)
    .sort((left, right) => right.scheduledFor.localeCompare(left.scheduledFor) || right.completedAt.localeCompare(left.completedAt));

  const ambiguousCount = resolved.filter((entry) => entry.ambiguous).length;
  const performances = resolved
    .filter((entry) => !entry.ambiguous)
    .slice(0, limit)
    .map((entry) => ({ sessionId: entry.sessionId, scheduledFor: entry.scheduledFor, completedAt: entry.completedAt, exerciseId, sets: entry.sets }));
  return { performances, ambiguousCount };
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

function dateForWeekday(weekStart, weekday) {
  const date = new Date(`${weekStart}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + ((weekday + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function weekdayForDate(dateKey) {
  return new Date(`${dateKey}T00:00:00Z`).getUTCDay();
}

function isDateInMondayWeek(dateKey, weekStart) {
  const weekEnd = new Date(`${weekStart}T00:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  const date = new Date(`${dateKey}T00:00:00Z`);
  return date >= new Date(`${weekStart}T00:00:00Z`) && date < weekEnd;
}

/**
 * A completed session belongs to its actual recorded calendar date. A session
 * done on a different weekday than its programme slot is acknowledged as a
 * reschedule; it never completes the unrelated slot that happened to be
 * planned on that actual date. Session IDs are de-duplicated defensively.
 *
 * `programmeStartDate`, when provided, prevents a day that falls before the
 * programme even existed from ever rendering as "missed" — that day's slot
 * could not have been trained, so it is "scheduled" instead (the same
 * neutral status a future day gets). This matters most right after
 * installing a programme or changing its schedule: the displayed week can
 * span dates earlier than start_date, and none of those are a missed
 * workout.
 *
 * @param {{
 *   slots: { id: string, weekday: number, name: string }[],
 *   sessions: ({ session_id?: string, training_slot_id?: string, scheduled_for?: string, completed_at?: string | null } | null | undefined)[] | null | undefined,
 *   weekStart: string,
 *   currentWeekday: number,
 *   activeSlotId?: string | null,
 *   programmeStartDate?: string | null,
 * }} input
 */
export function buildRebuiltWeeklyCompletionState({ slots, sessions, weekStart, currentWeekday, activeSlotId = null, programmeStartDate = null }) {
  const slotsById = new Map(slots.map((slot) => [slot.id, slot]));
  const completed = new Map();
  for (const session of sessions || []) {
    if (!session?.session_id || !session?.training_slot_id || !session?.scheduled_for || !session?.completed_at) continue;
    if (!slotsById.has(session.training_slot_id)) continue;
    // The RPC is already range-bounded, but keep the presentation layer
    // honest if it is ever called with a broader or cached response.
    if (!isDateInMondayWeek(session.scheduled_for, weekStart)) continue;
    completed.set(session.session_id, session);
  }

  const exactSlotIds = new Set();
  const rescheduledNamesByWeekday = new Map();
  for (const session of completed.values()) {
    const slot = slotsById.get(session.training_slot_id);
    const actualWeekday = weekdayForDate(session.scheduled_for);
    if (actualWeekday === slot.weekday && session.scheduled_for === dateForWeekday(weekStart, slot.weekday)) {
      exactSlotIds.add(slot.id);
      continue;
    }
    rescheduledNamesByWeekday.set(actualWeekday, [
      ...(rescheduledNamesByWeekday.get(actualWeekday) || []),
      slot.name,
    ]);
  }

  return {
    completedSessions: completed.size,
    workouts: buildRebuiltTrainingWeek(slots).map(({ weekday, label, slot }) => {
      const rescheduledNames = rescheduledNamesByWeekday.get(weekday);
      if (!slot) {
        return {
          id: `rebuilt-rest-${weekday}`,
          dayOfWeek: weekday,
          name: `${label} — Rest`,
          status: rescheduledNames?.length ? "rescheduled" : "rest",
          rescheduledNames,
        };
      }
      if (exactSlotIds.has(slot.id)) return { id: slot.id, dayOfWeek: weekday, name: slot.name, status: "completed", rescheduledNames };
      if (rescheduledNames?.length) return { id: slot.id, dayOfWeek: weekday, name: slot.name, status: "rescheduled", rescheduledNames };
      if (slot.id === activeSlotId) return { id: slot.id, dayOfWeek: weekday, name: slot.name, status: "in-progress" };
      // `programmeStartDate && ...` (not `Boolean(programmeStartDate) && ...`)
      // so the comparison below only ever runs once TS has narrowed
      // programmeStartDate to string, via plain identifier truthiness
      // narrowing rather than a newer, version-dependent Boolean() guard —
      // `<` is not valid between string and string | null.
      const beforeProgrammeStart = Boolean(programmeStartDate && dateForWeekday(weekStart, weekday) < programmeStartDate);
      return {
        id: slot.id,
        dayOfWeek: weekday,
        name: slot.name,
        status: !beforeProgrammeStart && ((weekday + 6) % 7) < ((currentWeekday + 6) % 7) ? "missed" : "scheduled",
      };
    }),
  };
}

export function rebuiltPrimaryExternalLoadVolume(rows) {
  return (rows || []).filter((row) => row.contribution === "primary").reduce(
    (total, row) => total + (Number.isFinite(Number(row.external_load_volume)) ? Number(row.external_load_volume) : 0),
    0,
  );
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
    ...(alternative.prescriptionLabel === undefined ? {} : { prescriptionLabel: alternative.prescriptionLabel }),
    ...(alternative.executionCue === undefined ? {} : { executionCue: alternative.executionCue }),
    ...(alternative.workingSetPrescriptions === undefined ? {} : { workingSetPrescriptions: alternative.workingSetPrescriptions }),
  };
}

// The installer in the applied forward migration 0014 uses this exact name as its durable V2
// identity. The schema has no separate programme-version column.
export const VINESH_HYPERTROPHY_V2_PROGRAMME_NAME = "Vinesh Hypertrophy Training V2";

const v2Slots = [
  { weekday: 1, name: "Upper A" },
  { weekday: 2, name: "Lower A" },
  { weekday: 4, name: "Upper B" },
  { weekday: 5, name: "Lower B" },
  { weekday: 6, name: "Specialization" },
];

/** @typedef {{ name: string, isActive: boolean }} V2ProgrammeCandidate */
// Split by the literal isActive value (rather than one isActive: boolean
// shape) so the overloads below can prove, at the type level, that a call
// passing isActive: false can never produce "active" — matching what the
// function body actually does. Without this split, TypeScript cannot tell
// the two branches apart and treats every present-programme call as
// capable of returning a bare, dataless { kind: "active" }, which is what
// caused the real build failure (training-rebuild-data.ts needs each
// call's return type to already rule "active" in or out correctly, not
// paper over it with a cast at the call site).
/** @typedef {{ name: string, isActive: true }} V2ActiveProgrammeCandidate */
/** @typedef {{ name: string, isActive: false }} V2InactiveProgrammeCandidate */
/** @typedef {{ name?: string | null } | null} V2OtherActiveProgramme */
/** @typedef {{ weekday: number, name: string }} V2ProgrammeScheduleSlot */
/** @typedef {{ kind: "not_installed" } | { kind: "other_active", programmeName: string }} V2ProgrammeAbsentSelection */
/** @typedef {{ kind: "other_active", programmeName: string } | { kind: "inactive", programmeName: string }} V2ProgrammeInactiveSelection */
/** @typedef {{ kind: "active" } | { kind: "invalid", programmeName: string }} V2ProgrammeActiveCandidateSelection */
/** @typedef {V2ProgrammeInactiveSelection | V2ProgrammeActiveCandidateSelection} V2ProgrammePresentSelection */
/** @typedef {V2ProgrammeAbsentSelection | V2ProgrammePresentSelection} V2ProgrammeSelectionStatus */

/**
 * @overload
 * @param {{ programme: null, otherActiveProgramme: V2OtherActiveProgramme, slots?: V2ProgrammeScheduleSlot[] }} input
 * @returns {V2ProgrammeAbsentSelection}
 */
/**
 * @overload
 * @param {{ programme: V2InactiveProgrammeCandidate, otherActiveProgramme: V2OtherActiveProgramme, slots?: V2ProgrammeScheduleSlot[] }} input
 * @returns {V2ProgrammeInactiveSelection}
 */
/**
 * @overload
 * @param {{ programme: V2ActiveProgrammeCandidate, otherActiveProgramme: V2OtherActiveProgramme, slots?: V2ProgrammeScheduleSlot[] }} input
 * @returns {V2ProgrammeActiveCandidateSelection}
 */
/**
 * Classify an owner-scoped rebuilt-programme read before any V2 screen uses
 * it.  This is intentionally stricter than an `is_active` filter: an active
 * four-day foundation programme is not a V2 programme.
 *
 * @param {{ programme: V2ProgrammeCandidate | null, otherActiveProgramme: V2OtherActiveProgramme, slots?: V2ProgrammeScheduleSlot[] }} input
 * @returns {V2ProgrammeSelectionStatus}
 */
export function classifyV2ProgrammeSelection({ programme, otherActiveProgramme, slots = [] }) {
  if (!programme) {
    return otherActiveProgramme
      ? { kind: "other_active", programmeName: otherActiveProgramme.name || "another rebuilt programme" }
      : { kind: "not_installed" };
  }
  if (!programme.isActive) {
    // A V2 row survives deactivation (e.g. switching to V3) rather than
    // being deleted, so this branch is reached just as often as the
    // "no row at all" branch above when some other programme has taken
    // over — it must make the same otherActiveProgramme check, or an
    // account that switched programmes falls into "V2 inactive" instead
    // of "some other programme is active".
    return otherActiveProgramme
      ? { kind: "other_active", programmeName: otherActiveProgramme.name || "another rebuilt programme" }
      : { kind: "inactive", programmeName: programme.name };
  }
  const expected = new Set(v2Slots.map((slot) => `${slot.weekday}:${slot.name}`));
  const actual = new Set((slots || []).map((slot) => `${slot.weekday}:${slot.name}`));
  if (actual.size !== expected.size || [...expected].some((slot) => !actual.has(slot))) {
    return { kind: "invalid", programmeName: programme.name };
  }
  return { kind: "active" };
}

export const VINESH_HYPERTROPHY_V3_PROGRAMME_NAME = "V3 – 12-Week Physique Lean Bulk";

// Only the five names and their relative (chronological) order are fixed —
// NOT specific weekday numbers. V3's schedule can be moved to any 5
// distinct weekdays (0-6); e.g. moving Day 4/Day 5 from Thu/Fri to Fri/Sat
// is a supported schedule change, not an invalid programme. Validating
// exact weekday:name pairs here (the original design) broke the moment
// that move happened in production: Day 4 at weekday 5 and Day 5 at
// weekday 6 matched neither hardcoded pair, so the whole programme read
// as "invalid" on every screen.
const v3SlotNamesInOrder = [
  "Day 1 — Chest + Triceps",
  "Day 2 — Back + Biceps",
  "Day 3 — Legs + Arm Finisher",
  "Day 4 — Shoulders + Arms",
  "Day 5 — Upper (Width + Chest)",
];

/** @typedef {{ kind: "not_installed" } | { kind: "other_active", programmeName: string }} V3ProgrammeAbsentSelection */
/** @typedef {{ kind: "other_active", programmeName: string } | { kind: "inactive", programmeName: string }} V3ProgrammeInactiveSelection */
/** @typedef {{ kind: "active" } | { kind: "invalid", programmeName: string }} V3ProgrammeActiveCandidateSelection */
/** @typedef {V3ProgrammeInactiveSelection | V3ProgrammeActiveCandidateSelection} V3ProgrammePresentSelection */
/** @typedef {V3ProgrammeAbsentSelection | V3ProgrammePresentSelection} V3ProgrammeSelectionStatus */

/**
 * @overload
 * @param {{ programme: null, otherActiveProgramme: V2OtherActiveProgramme, slots?: V2ProgrammeScheduleSlot[] }} input
 * @returns {V3ProgrammeAbsentSelection}
 */
/**
 * @overload
 * @param {{ programme: V2InactiveProgrammeCandidate, otherActiveProgramme: V2OtherActiveProgramme, slots?: V2ProgrammeScheduleSlot[] }} input
 * @returns {V3ProgrammeInactiveSelection}
 */
/**
 * @overload
 * @param {{ programme: V2ActiveProgrammeCandidate, otherActiveProgramme: V2OtherActiveProgramme, slots?: V2ProgrammeScheduleSlot[] }} input
 * @returns {V3ProgrammeActiveCandidateSelection}
 */
/**
 * The V3 counterpart to classifyV2ProgrammeSelection, same contract and
 * semantics, its own five-day schedule.
 *
 * @param {{ programme: V2ProgrammeCandidate | null, otherActiveProgramme: V2OtherActiveProgramme, slots?: V2ProgrammeScheduleSlot[] }} input
 * @returns {V3ProgrammeSelectionStatus}
 */
export function classifyV3ProgrammeSelection({ programme, otherActiveProgramme, slots = [] }) {
  if (!programme) {
    return otherActiveProgramme
      ? { kind: "other_active", programmeName: otherActiveProgramme.name || "another rebuilt programme" }
      : { kind: "not_installed" };
  }
  if (!programme.isActive) {
    // Symmetric with classifyV2ProgrammeSelection: a V3 row also survives
    // deactivation (e.g. rolling back to V2), so the rollback case must
    // report "V2 is active" here, not "V3 inactive".
    return otherActiveProgramme
      ? { kind: "other_active", programmeName: otherActiveProgramme.name || "another rebuilt programme" }
      : { kind: "inactive", programmeName: programme.name };
  }
  // Exactly 5 slots, on 5 DISTINCT weekdays, whose names - read in
  // ascending weekday order - are exactly Day 1 through Day 5 in that
  // order. This rejects a wrong count, a duplicate weekday, a missing or
  // renamed Day, or Days out of chronological order, while accepting any
  // 5 distinct weekdays 0-6 those Days happen to sit on.
  const sortedSlots = [...(slots || [])].sort((left, right) => left.weekday - right.weekday);
  const distinctWeekdays = new Set(sortedSlots.map((slot) => slot.weekday));
  const namesInWeekdayOrder = sortedSlots.map((slot) => slot.name);
  const isValidSchedule =
    sortedSlots.length === v3SlotNamesInOrder.length &&
    distinctWeekdays.size === v3SlotNamesInOrder.length &&
    namesInWeekdayOrder.every((name, index) => name === v3SlotNamesInOrder[index]);
  if (!isValidSchedule) {
    return { kind: "invalid", programmeName: programme.name };
  }
  return { kind: "active" };
}

/**
 * Only V3 carries a calibration/progression/deload cycle, so only V3's
 * history should ever be deload-filtered. Passing these options for V2
 * would wrongly impose a cycle it was never designed with onto its own,
 * otherwise-ordinary training history — V2 must always get back `{}`.
 * @param {{ kind: "v2" | "v3", startDate: string, cycleRestart: { restartDate: string, restartWeek: number } | null } | null} programmeContext
 */
export function recentHistoryOptions(programmeContext) {
  return programmeContext?.kind === "v3"
    ? { programmeStartDate: programmeContext.startDate, cycleRestart: programmeContext.cycleRestart }
    : {};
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

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The substitution audit RPC needs both the persisted session-exercise row and
 * the permitted programme-option row. These identifiers are internal UI data,
 * never fields the athlete should have to provide.
 */
export function validateRebuiltSessionSubstitutionRequest({
  sessionExerciseId,
  trainingSlotExerciseId,
  confirmation,
}) {
  if (typeof sessionExerciseId !== "string" || !uuidPattern.test(sessionExerciseId))
    return "The active session exercise is unavailable. Refresh the workout and try again.";
  if (typeof trainingSlotExerciseId !== "string" || !uuidPattern.test(trainingSlotExerciseId))
    return "That exercise alternative is unavailable. Refresh the workout and choose it again.";
  return validateSubstitutionConfirmation(confirmation);
}

/**
 * Request IDs make a retry of the same confirmed swap idempotent. Use only
 * browser cryptographic randomness; an insecure fallback would weaken the
 * audit trail and could collide with another confirmation.
 */
export function createTrainingRequestId(cryptoApi = globalThis.crypto) {
  if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID();
  if (typeof cryptoApi?.getRandomValues !== "function") return "";
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function formatTrainingSet(set, loggingUnit) {
  const effort = set.rir_actual === null ? "" : ` · ${set.rir_actual} RIR`;
  if (loggingUnit === "bodyweight") return `Bodyweight × ${set.reps}${effort}`;
  if (loggingUnit === "assistance_kg") return `${set.assistance_kg} kg assistance × ${set.reps}${effort}`;
  return `${set.load_kg} kg × ${set.reps}${effort}`;
}

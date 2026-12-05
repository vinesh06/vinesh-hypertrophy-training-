import { applyTrainingAlternative } from "./training-rebuild-logic.mjs";
import type {
  RebuiltTrainingSlot,
  TrainingAlternative,
  TrainingSessionExercise,
  TrainingSetDraft,
  TrainingSetLog,
  TrainingWorkingSetPrescription,
} from "./training-rebuild-types";

export type MockV2SlotPlan = {
  slot: RebuiltTrainingSlot;
  alternatives: TrainingAlternative[];
};

export type MockOriginalPrescription = {
  trainingSlotExerciseId: string;
  exerciseId: string;
  exerciseNameSnapshot: string;
  prescriptionLabel: string | null;
  executionCue: string | null;
  workingSetPrescriptions: TrainingWorkingSetPrescription[];
};

export type MockV2Session = {
  id: string;
  slotId: string;
  exercises: TrainingSessionExercise[];
  logs: TrainingSetLog[];
  originals: Record<string, MockOriginalPrescription>;
  completed: boolean;
};

type MockSaveResult = { success: true; saved: TrainingSetLog } | { success: false; message: string };
type MockSubstitutionResult = { success: true; selectionRevision: number } | { success: false; message: string };
type MockCompletionResult = { success: true } | { success: false; message: string };

function clonePrescriptions(value: TrainingWorkingSetPrescription[]) {
  return value.map((set) => ({ ...set }));
}

function defaultAlternatives(plan: MockV2SlotPlan) {
  const byRole = new Map<string, TrainingAlternative[]>();
  for (const option of plan.alternatives) {
    byRole.set(option.roleKey, [...(byRole.get(option.roleKey) || []), option]);
  }
  return [...byRole.entries()]
    .sort(([, left], [, right]) => left[0].orderIndex - right[0].orderIndex)
    .map(([roleKey, options]) => {
      const selected = options.find((option) => option.isDefault) || options[0];
      return { roleKey, selected, options };
    });
}

export function createMockV2Session(plan: MockV2SlotPlan): MockV2Session {
  const sessionId = `mock-session-${plan.slot.id}`;
  const originals: Record<string, MockOriginalPrescription> = {};
  const exercises = defaultAlternatives(plan).map(({ roleKey, selected, options }) => {
    const id = `mock-session-exercise-${plan.slot.id}-${roleKey}`;
    originals[id] = {
      trainingSlotExerciseId: selected.id,
      exerciseId: selected.exercise.id,
      exerciseNameSnapshot: selected.exercise.displayName,
      prescriptionLabel: selected.prescriptionLabel,
      executionCue: selected.executionCue,
      workingSetPrescriptions: clonePrescriptions(selected.workingSetPrescriptions),
    };
    return {
      id,
      selectionRevision: 0,
      skippedAt: null,
      skippedReason: null,
      orderIndex: selected.orderIndex,
      roleKey,
      exerciseId: selected.exercise.id,
      exerciseNameSnapshot: selected.exercise.displayName,
      loggingUnit: selected.exercise.loggingUnit,
      targetSets: selected.targetSets,
      repMin: selected.repMin,
      repMax: selected.repMax,
      rirTarget: selected.rirTarget,
      restSeconds: selected.restSeconds,
      progressionIncrementKg: selected.progressionIncrementKg,
      prescriptionLabel: selected.prescriptionLabel,
      executionCue: selected.executionCue,
      supersetGroup: null,
      workingSetPrescriptions: clonePrescriptions(selected.workingSetPrescriptions),
      alternatives: options,
    };
  });

  return { id: sessionId, slotId: plan.slot.id, exercises, logs: [], originals, completed: false };
}

export class MockV2WorkoutAdapter {
  private sessions = new Map<string, MockV2Session>();

  startOrResume(plan: MockV2SlotPlan) {
    const existing = this.sessions.get(plan.slot.id);
    if (existing && !existing.completed) return existing;
    const session = createMockV2Session(plan);
    this.sessions.set(plan.slot.id, session);
    return session;
  }

  sessionFor(slotId: string) {
    return this.sessions.get(slotId) || null;
  }

  saveSet(sessionExerciseId: string, draft: TrainingSetDraft): MockSaveResult {
    const session = this.sessionContaining(sessionExerciseId);
    if (!session || session.completed) return { success: false, message: "Mock session exercise is unavailable for logging." };
    const exercise = session.exercises.find((item) => item.id === sessionExerciseId);
    if (!exercise) return { success: false, message: "Mock session exercise is unavailable for logging." };
    const saved: TrainingSetLog = {
      id: `mock-set-${sessionExerciseId}-${draft.set_kind}-${draft.set_number}`,
      sessionExerciseId,
      ...draft,
    };
    session.logs = [
      ...session.logs.filter((log) => !(log.sessionExerciseId === sessionExerciseId && log.set_kind === draft.set_kind && log.set_number === draft.set_number)),
      saved,
    ];
    return { success: true, saved };
  }

  substitute(sessionExerciseId: string, alternative: TrainingAlternative): MockSubstitutionResult {
    const session = this.sessionContaining(sessionExerciseId);
    if (!session || session.completed) return { success: false, message: "Mock session exercise is unavailable." };
    if (session.logs.some((log) => log.sessionExerciseId === sessionExerciseId)) {
      return { success: false, message: "Exercise selection cannot change after sets have been logged." };
    }
    const index = session.exercises.findIndex((exercise) => exercise.id === sessionExerciseId);
    if (index < 0 || session.exercises[index].roleKey !== alternative.roleKey) {
      return { success: false, message: "Selected alternative is not available for this mock session role." };
    }
    const current = session.exercises[index];
    session.exercises[index] = {
      ...applyTrainingAlternative(current, alternative),
      selectionRevision: current.selectionRevision + 1,
      workingSetPrescriptions: clonePrescriptions(alternative.workingSetPrescriptions),
    };
    return { success: true, selectionRevision: session.exercises[index].selectionRevision };
  }

  complete(sessionId: string): MockCompletionResult {
    const session = [...this.sessions.values()].find((item) => item.id === sessionId);
    if (!session) return { success: false, message: "Mock session is unavailable for completion." };
    const incomplete = session.exercises.some((exercise) =>
      session.logs.filter((log) => log.sessionExerciseId === exercise.id && log.set_kind === "working").length < exercise.targetSets,
    );
    if (incomplete) return { success: false, message: "Complete each prescribed working set before finishing." };
    session.completed = true;
    return { success: true };
  }

  reset() {
    this.sessions.clear();
  }

  private sessionContaining(sessionExerciseId: string) {
    return [...this.sessions.values()].find((session) => session.exercises.some((exercise) => exercise.id === sessionExerciseId));
  }
}

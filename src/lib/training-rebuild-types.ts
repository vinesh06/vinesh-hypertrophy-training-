export type TrainingLoggingUnit =
  | "external_load_kg"
  | "bodyweight"
  | "assistance_kg";
export type TrainingSetKind = "warmup" | "working";

/**
 * A working-set instruction is deliberately separate from a completed set
 * log. It can describe a back-off or intensity technique without turning
 * that instruction into an extra hypertrophy working set.
 */
export type TrainingWorkingSetPrescription = {
  setNumber: number;
  repMin: number | null;
  repMax: number | null;
  rirMin: number | null;
  rirMax: number | null;
  restMinSeconds: number | null;
  restMaxSeconds: number | null;
  technicalFailure: boolean;
  loadInstruction: string | null;
  techniqueInstruction: string | null;
};

export type TrainingAlternative = {
  id: string;
  roleKey: string;
  isDefault: boolean;
  orderIndex: number;
  targetSets: number;
  repMin: number;
  repMax: number;
  rirTarget: number;
  restSeconds: number;
  progressionIncrementKg: number | null;
  prescriptionLabel: string | null;
  executionCue: string | null;
  workingSetPrescriptions: TrainingWorkingSetPrescription[];
  exercise: {
    id: string;
    displayName: string;
    description: string | null;
    loggingUnit: TrainingLoggingUnit;
    equipment: string[];
  };
};

export type TrainingSetLog = {
  id?: string;
  sessionExerciseId: string;
  set_kind: TrainingSetKind;
  set_number: number;
  load_kg: number | null;
  assistance_kg: number | null;
  reps: number;
  rir_actual: number | null;
  notes?: string | null;
};

export type TrainingSessionExercise = {
  id: string;
  selectionRevision: number;
  skippedAt: string | null;
  skippedReason: string | null;
  orderIndex: number;
  roleKey: string;
  exerciseId: string;
  exerciseNameSnapshot: string;
  loggingUnit: TrainingLoggingUnit;
  targetSets: number;
  repMin: number;
  repMax: number;
  rirTarget: number;
  restSeconds: number;
  progressionIncrementKg: number | null;
  prescriptionLabel: string | null;
  executionCue: string | null;
  workingSetPrescriptions: TrainingWorkingSetPrescription[];
  alternatives: TrainingAlternative[];
};

export type TrainingSetDraft = Omit<TrainingSetLog, "id" | "sessionExerciseId">;

export type HistoricalTrainingSetDraft = TrainingSetDraft & { notes?: string | null };

export type HistoricalTrainingExerciseSubmission = {
  trainingSlotExerciseId: string;
  loggingUnit: TrainingLoggingUnit;
  sets: HistoricalTrainingSetDraft[];
};

export type HistoricalTrainingSessionSubmission = {
  trainingSlotId: string;
  occurredOn: string;
  requestId: string;
  exercises: HistoricalTrainingExerciseSubmission[];
};

export type HistoricalTrainingSessionResult = {
  id: string;
  occurredOn: string;
  completedAt: string;
};

export type RebuiltTrainingProgram = {
  id: string;
  name: string;
  startDate: string;
  programmeGuidance: string[];
};

export type RebuiltTrainingSlot = {
  id: string;
  programId: string;
  weekday: number;
  name: string;
  trainingIntent: string;
  orderIndex: number;
};

export type RebuiltTrainingSession = {
  id: string;
  trainingSlotId: string;
  scheduledFor: string;
  startedAt: string;
  completedAt: string | null;
};

export type TrainingHistoryEntry = {
  sessionId: string;
  completedAt: string;
  scheduledFor: string;
  sets: Pick<TrainingSetLog, "set_number" | "load_kg" | "assistance_kg" | "reps" | "rir_actual">[];
};

export type RebuiltPreviousPerformance = {
  sessionId: string;
  completedAt: string;
  scheduledFor: string;
  exerciseId: string;
  sets: Pick<TrainingSetLog, "set_kind" | "set_number" | "load_kg" | "assistance_kg" | "reps" | "rir_actual">[];
};

export type RebuiltPreviousPerformanceState =
  | { status: "available"; performance: RebuiltPreviousPerformance }
  | { status: "none" }
  | { status: "ambiguous"; message: string }
  | { status: "unavailable"; message: string };

export type TrainingPersonalRecord = {
  exerciseId: string;
  exerciseName: string;
  loggingUnit: TrainingLoggingUnit;
  heaviestLoadKg: number | null;
  mostReps: number | null;
  bestEstimated1Rm: number | null;
  lowestAssistanceKg: number | null;
};

export type TrainingMuscleVolume = {
  muscleName: string;
  contribution: "primary" | "secondary";
  workingSets: number;
  creditedSets: number;
  externalLoadVolume: number;
  completedSessions: number;
};

export type CompletedTrainingSession = {
  sessionId: string;
  trainingSlotId: string;
  completedAt: string;
  scheduledFor: string;
};

export type BodyweightTrendPoint = {
  weightKg: number;
  recordedAt: string;
};

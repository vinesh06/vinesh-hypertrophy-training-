export type PerformanceSet = {
  weight: number;
  reps: number;
  rir_actual: number | null;
  set_number: number;
};

export type ProgressionStatus = {
  label:
    | "Ready to progress"
    | "Progressing"
    | "Maintaining"
    | "Below previous performance"
    | "No previous data";
  detail: string;
  tone: "success" | "neutral" | "caution";
};

export function targetRir(
  target: string | null,
  setNumber: number,
  totalSets: number,
) {
  const values = (target?.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!values.length) return null;
  if (values.length === 1 || totalSets === 1) return values[0];
  return (
    Math.round(
      (values[0] +
        ((values.at(-1)! - values[0]) * (setNumber - 1)) / (totalSets - 1)) *
        10,
    ) / 10
  );
}

function rirMeetsTarget(actual: number | null, expected: number | null) {
  if (expected === null) return true;
  // A one-RIR tolerance accommodates normal estimation error, while preventing
  // a set taken substantially past the prescribed effort from earning a load increase.
  return actual !== null && actual >= expected - 1 && actual <= expected + 1;
}

function reachedProgressionTarget(
  sets: PerformanceSet[],
  targetSets: number,
  repMax: number,
  rirTarget: string | null,
) {
  const working = [...sets]
    .sort((a, b) => a.set_number - b.set_number)
    .slice(0, targetSets);
  return (
    working.length === targetSets &&
    working.every(
      (set) =>
        set.reps >= repMax &&
        rirMeetsTarget(
          set.rir_actual,
          targetRir(rirTarget, set.set_number, targetSets),
        ),
    )
  );
}

export type NextWorkoutRecommendation = {
  weight: number | null;
  label:
    | "Increase load"
    | "Keep load"
    | "Start with baseline"
    | "Choose a starting load";
  detail: string;
};

export function getNextWorkoutRecommendation({
  previous,
  targetSets,
  repMin,
  repMax,
  rirTarget,
  progressionIncrement,
  defaultWorkingWeight,
}: {
  previous?: PerformanceSet[];
  targetSets: number;
  repMin: number;
  repMax: number;
  rirTarget: string | null;
  progressionIncrement: number;
  defaultWorkingWeight: number | null;
}): NextWorkoutRecommendation {
  if (!previous?.length) {
    if (defaultWorkingWeight !== null)
      return {
        weight: defaultWorkingWeight,
        label: "Start with baseline",
        detail: `Program baseline: ${defaultWorkingWeight} kg. Aim for ${repMin}–${repMax} reps.`,
      };
    return {
      weight: null,
      label: "Choose a starting load",
      detail: `No completed performance yet. Choose a controlled load for ${repMin}–${repMax} reps.`,
    };
  }
  if (reachedProgressionTarget(previous, targetSets, repMax, rirTarget)) {
    const weight =
      Math.max(...previous.map((set) => set.weight)) + progressionIncrement;
    return {
      weight,
      label: "Increase load",
      detail: `Last session reached ${repMax} reps across all ${targetSets} working sets at the prescribed RIR. Add ${progressionIncrement} kg and work within ${repMin}–${repMax} reps.`,
    };
  }
  return {
    weight: Math.max(...previous.map((set) => set.weight)),
    label: "Keep load",
    detail: `Keep your previous working loads and aim to improve within ${repMin}–${repMax} reps.`,
  };
}

export function getProgressionStatus({
  current,
  previous,
  targetSets,
  repMin,
  repMax,
  rirTarget,
}: {
  current: PerformanceSet[];
  previous?: PerformanceSet[];
  targetSets: number;
  repMin: number;
  repMax: number;
  rirTarget: string | null;
}): ProgressionStatus {
  if (!current.length)
    return {
      label: "No previous data",
      detail: previous?.length
        ? "Log today’s sets to compare with your last session."
        : "Your first logged performance will establish a baseline.",
      tone: "neutral",
    };
  const working = [...current]
    .sort((a, b) => a.set_number - b.set_number)
    .slice(0, targetSets);
  const qualified = reachedProgressionTarget(
    current,
    targetSets,
    repMax,
    rirTarget,
  );
  if (qualified)
    return {
      label: "Ready to progress",
      detail: `All ${targetSets} sets reached ${repMax} reps at the required RIR.`,
      tone: "success",
    };
  if (!previous?.length)
    return {
      label: "Progressing",
      detail: `Stay within ${repMin}–${repMax} reps and log each set to build your baseline.`,
      tone: "neutral",
    };
  const currentTop = Math.max(...working.map((set) => set.weight * set.reps));
  const previousTop = Math.max(...previous.map((set) => set.weight * set.reps));
  const currentReps = working.reduce((sum, set) => sum + set.reps, 0);
  const previousReps = previous.reduce((sum, set) => sum + set.reps, 0);
  if (currentTop < previousTop * 0.9)
    return {
      label: "Below previous performance",
      detail:
        "Performance is meaningfully below your last session. Maintain the load and review your next set.",
      tone: "caution",
    };
  if (currentReps > previousReps)
    return {
      label: "Progressing",
      detail: `You added ${currentReps - previousReps} rep${currentReps - previousReps === 1 ? "" : "s"} compared with your last session.`,
      tone: "success",
    };
  return {
    label: "Maintaining",
    detail: "Keep the current load and aim for 1–2 more reps when form allows.",
    tone: "neutral",
  };
}

export function trainingStreak(completedDates: string[]) {
  const days = new Set(
    completedDates.map((date) => new Date(date).toISOString().slice(0, 10)),
  );
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  if (!days.has(cursor.toISOString().slice(0, 10)))
    cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export type PerformanceSet = { weight: number; reps: number; rir_actual: number | null; set_number: number };

export type ProgressionStatus = {
  label: "Ready to progress" | "Progressing" | "Maintaining" | "Below previous performance" | "No previous data";
  detail: string;
  tone: "success" | "neutral" | "caution";
};

function targetRir(target: string | null, setNumber: number, totalSets: number) {
  const values = (target?.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!values.length) return null;
  if (values.length === 1 || totalSets === 1) return values[0];
  return Math.round((values[0] + ((values.at(-1)! - values[0]) * (setNumber - 1)) / (totalSets - 1)) * 10) / 10;
}

export function getProgressionStatus({ current, previous, targetSets, repMin, repMax, rirTarget }: { current: PerformanceSet[]; previous?: PerformanceSet[]; targetSets: number; repMin: number; repMax: number; rirTarget: string | null }): ProgressionStatus {
  if (!current.length) return { label: "No previous data", detail: previous?.length ? "Log today’s sets to compare with your last session." : "Your first logged performance will establish a baseline.", tone: "neutral" };
  const working = [...current].sort((a, b) => a.set_number - b.set_number).slice(0, targetSets);
  const qualified = working.length === targetSets && working.every((set) => {
    const expected = targetRir(rirTarget, set.set_number, targetSets);
    return set.reps >= repMax && (expected === null || (set.rir_actual !== null && set.rir_actual <= expected));
  });
  if (qualified) return { label: "Ready to progress", detail: `All ${targetSets} sets reached ${repMax} reps at the required RIR.`, tone: "success" };
  if (!previous?.length) return { label: "Progressing", detail: `Stay within ${repMin}–${repMax} reps and log each set to build your baseline.`, tone: "neutral" };
  const currentTop = Math.max(...working.map((set) => set.weight * set.reps));
  const previousTop = Math.max(...previous.map((set) => set.weight * set.reps));
  const currentReps = working.reduce((sum, set) => sum + set.reps, 0);
  const previousReps = previous.reduce((sum, set) => sum + set.reps, 0);
  if (currentTop < previousTop * 0.9) return { label: "Below previous performance", detail: "Performance is meaningfully below your last session. Maintain the load and review your next set.", tone: "caution" };
  if (currentReps > previousReps) return { label: "Progressing", detail: `You added ${currentReps - previousReps} rep${currentReps - previousReps === 1 ? "" : "s"} compared with your last session.`, tone: "success" };
  return { label: "Maintaining", detail: "Keep the current load and aim for 1–2 more reps when form allows.", tone: "neutral" };
}

export function trainingStreak(completedDates: string[]) {
  const days = new Set(completedDates.map((date) => new Date(date).toISOString().slice(0, 10)));
  const cursor = new Date(); cursor.setHours(0, 0, 0, 0);
  if (!days.has(cursor.toISOString().slice(0, 10))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(cursor.toISOString().slice(0, 10))) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}

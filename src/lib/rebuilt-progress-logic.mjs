/** @typedef {{ setNumber: number, loadKg: number | null, assistanceKg: number | null, reps: number }} LoggedSet */
/** @typedef {{ exerciseId: string, name: string, sets: LoggedSet[] }} LoggedExercise */
/** @typedef {{ id: string, slotId: string, slotName: string, date: string, exercises: LoggedExercise[] }} LoggedSession */
/** @typedef {"external_load_kg" | "assistance_kg" | "bodyweight"} MetricUnit */
/** @typedef {{ unit: MetricUnit, value: number, set: LoggedSet }} BestSet */
/** @typedef {{ exerciseId: string, name: string, unit: MetricUnit, value: number, set: LoggedSet, date: string }} PersonalRecord */

/** @param {string} dateKey @param {number} days */
function addDays(dateKey, days) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** @param {string} dateKey */
function weekdayOf(dateKey) {
  return new Date(`${dateKey}T00:00:00Z`).getUTCDay();
}

/** @param {string} dateKey */
function mondayOf(dateKey) {
  return addDays(dateKey, -((weekdayOf(dateKey) + 6) % 7));
}

/**
 * Every planned workout that is already due, or was done early, since the
 * programme started. A workout counts as completed when its slot was finished
 * at any point in the same Monday-Sunday week, so moving a session by a day is
 * not a miss. Today only counts once it is done.
 *
 * @param {{ slots: { id: string, weekday: number }[], sessions: { slotId: string, date: string }[], startDate: string, today: string }} input
 * @returns {{ date: string, weekStart: string, completed: boolean }[]}
 */
export function plannedWorkouts({ slots, sessions, startDate, today }) {
  const done = new Set(sessions.map((session) => `${session.slotId}:${mondayOf(session.date)}`));
  const planned = [];
  for (let date = startDate; date <= addDays(mondayOf(today), 6); date = addDays(date, 1)) {
    const slot = slots.find((item) => item.weekday === weekdayOf(date));
    if (!slot) continue;
    const weekStart = mondayOf(date);
    const completed = done.has(`${slot.id}:${weekStart}`);
    if (completed || date < today) planned.push({ date, weekStart, completed });
  }
  return planned;
}

/** @param {{ weekStart: string, completed: boolean }[]} planned @param {number} [limit] */
export function weeklyConsistency(planned, limit = 6) {
  /** @type {Map<string, { weekStart: string, completed: number, scheduled: number }>} */
  const weeks = new Map();
  for (const workout of planned) {
    const week = weeks.get(workout.weekStart) || { weekStart: workout.weekStart, completed: 0, scheduled: 0 };
    week.scheduled += 1;
    if (workout.completed) week.completed += 1;
    weeks.set(workout.weekStart, week);
  }
  return [...weeks.values()].slice(-limit);
}

/** Planned workouts completed in a row, counting back from the latest one due. @param {{ completed: boolean }[]} planned */
export function workoutStreak(planned) {
  let streak = 0;
  for (let index = planned.length - 1; index >= 0 && planned[index].completed; index -= 1) streak += 1;
  return streak;
}

/** @param {LoggedSet} set @returns {BestSet} */
function measure(set) {
  if (set.loadKg !== null) return { unit: "external_load_kg", value: set.loadKg * (1 + set.reps / 30), set };
  if (set.assistanceKg !== null) return { unit: "assistance_kg", value: set.assistanceKg, set };
  return { unit: "bodyweight", value: set.reps, set };
}

/** Less machine assistance is better; more load or reps is better. @param {BestSet} candidate @param {BestSet} current */
function beats(candidate, current) {
  if (candidate.unit !== current.unit) return false;
  return candidate.unit === "assistance_kg" ? candidate.value < current.value : candidate.value > current.value;
}

/** @param {LoggedSet[]} sets @returns {BestSet | null} */
function bestSet(sets) {
  /** @type {BestSet | null} */
  let best = null;
  for (const set of sets) {
    const measured = measure(set);
    if (!best || beats(measured, best)) best = measured;
  }
  return best;
}

/** @param {LoggedSession[]} sessions */
function oldestFirst(sessions) {
  return [...sessions].sort((left, right) => left.date.localeCompare(right.date));
}

/**
 * Keep one programme's sessions. Loads are not comparable across programmes:
 * the same dumbbell press was logged as total weight in one and per hand in
 * the next, which would read as a strength collapse.
 *
 * @param {LoggedSession[]} sessions @param {{ id: string }[]} slots
 */
export function planSessions(sessions, slots) {
  const slotIds = new Set(slots.map((slot) => slot.id));
  return sessions.filter((session) => slotIds.has(session.slotId));
}

/** Best set per session for each exercise, heaviest lift first. @param {LoggedSession[]} sessions */
export function exerciseTrends(sessions) {
  /** @type {Map<string, { exerciseId: string, name: string, unit: MetricUnit, points: { date: string, value: number }[] }>} */
  const trends = new Map();
  for (const session of oldestFirst(sessions)) {
    for (const exercise of session.exercises) {
      const best = bestSet(exercise.sets);
      if (!best) continue;
      const trend = trends.get(exercise.exerciseId) || { exerciseId: exercise.exerciseId, name: exercise.name, unit: best.unit, points: [] };
      trend.points.push({ date: session.date, value: best.value });
      trends.set(exercise.exerciseId, trend);
    }
  }
  const load = (/** @type {{ unit: MetricUnit, points: { value: number }[] }} */ trend) => trend.unit === "external_load_kg" ? Math.max(...trend.points.map((point) => point.value)) : 0;
  return [...trends.values()].sort((left, right) => load(right) - load(left) || left.name.localeCompare(right.name));
}

/**
 * Best set per exercise, plus the most recent time an earlier best was
 * beaten. A first-ever performance is a baseline, not a new record.
 *
 * @param {LoggedSession[]} sessions
 * @returns {{ records: PersonalRecord[], latest: PersonalRecord | null }}
 */
export function personalRecords(sessions) {
  /** @type {Map<string, PersonalRecord>} */
  const records = new Map();
  /** @type {{ record: PersonalRecord, gain: number } | null} */
  let latest = null;
  for (const session of oldestFirst(sessions)) {
    for (const exercise of session.exercises) {
      const best = bestSet(exercise.sets);
      if (!best) continue;
      const previous = records.get(exercise.exerciseId);
      if (previous && !beats(best, previous)) continue;
      const record = { exerciseId: exercise.exerciseId, name: exercise.name, ...best, date: session.date };
      records.set(exercise.exerciseId, record);
      if (!previous) continue;
      const gain = previous.value ? Math.abs(best.value - previous.value) / previous.value : 0;
      if (!latest || session.date > latest.record.date || gain > latest.gain) latest = { record, gain };
    }
  }
  return {
    records: [...records.values()].sort((left, right) => right.date.localeCompare(left.date) || left.name.localeCompare(right.name)),
    latest: latest ? latest.record : null,
  };
}

/** @param {LoggedSet} set */
export function formatBestSet(set) {
  if (set.loadKg !== null) return `${set.loadKg} kg × ${set.reps}`;
  if (set.assistanceKg !== null) return `${set.assistanceKg} kg assist × ${set.reps}`;
  return `${set.reps} reps`;
}

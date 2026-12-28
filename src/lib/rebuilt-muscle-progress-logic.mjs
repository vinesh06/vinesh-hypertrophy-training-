function addDays(dateKey, days) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * The rebuilt muscle RPC accepts inclusive calendar-date bounds. Keep each
 * Monday--Sunday request disjoint so a completed working set belongs to one
 * week only. The RPC is the chronology authority: it filters on
 * coalesce(occurred_on, scheduled_for), never completed_at.
 */
export function rebuiltMuscleWeekWindow(weekStart) {
  return { p_from: weekStart, p_to: addDays(weekStart, 6) };
}

/** Keep database failures visibly distinct from a successful empty result. */
export function describeMuscleAnalyticsError(error) {
  const value = error && typeof error === "object" ? error : {};
  const code = typeof value.code === "string" ? value.code.trim() : "";
  const message = typeof value.message === "string" ? value.message.trim() : "";
  return [code, message].filter(Boolean).join(": ") || "The analytics query failed without an error message.";
}

function mondayForDate(dateKey) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - mondayOffset);
  return date.toISOString().slice(0, 10);
}

/**
 * Discover history from persisted completed-session chronology rather than a
 * rolling display window. `training_completed_sessions` has already applied
 * user scope and resolves occurred_on before scheduled_for.
 */
export function rebuiltMuscleWeekStarts(currentWeekStart, completedSessions) {
  return Array.from(new Set([
    currentWeekStart,
    ...(completedSessions || []).map((session) => mondayForDate(session?.scheduled_for)).filter(Boolean),
  ])).sort().reverse();
}

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

/**
 * Preserve the RPC's primary/direct and secondary credit separately. There is
 * deliberately no legacy input here: legacy analytics stay on their own path.
 */
export function rebuiltMuscleWeekRows(weekStart, volumeRows) {
  const rows = new Map();
  for (const row of volumeRows || []) {
    const muscleName = typeof row.muscle_name === "string" ? row.muscle_name : "";
    const contribution = row.contribution === "secondary" ? "secondary" : row.contribution === "primary" ? "primary" : null;
    if (!muscleName || !contribution) continue;
    const key = `${muscleName}\u0000${contribution}`;
    const current = rows.get(key) || {
      weekStart,
      muscleName,
      contribution,
      workingSets: 0,
      creditedSets: 0,
      externalLoadVolume: 0,
      completedSessions: 0,
    };
    current.workingSets += finite(row.working_sets);
    current.creditedSets += finite(row.credited_sets);
    current.externalLoadVolume += finite(row.external_load_volume);
    current.completedSessions = Math.max(current.completedSessions, finite(row.completed_sessions));
    rows.set(key, current);
  }
  return [...rows.values()];
}

/** Database muscle keys are snake_case; show "triceps_long_head" as "Triceps long head". @param {string} name */
export function formatMuscleName(name) {
  const words = name.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

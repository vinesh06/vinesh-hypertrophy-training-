/**
 * Legacy sessions store a programme-relative week number, which can repeat
 * after a programme reaches its configured duration. Completion UI must use
 * the athlete's local calendar week instead of that reusable number.
 */
export function legacySessionsForCalendarWeek({
  activeSessions,
  completedSessions,
  weekStart,
  weekEnd,
  localDateKey,
}) {
  const activeByDay = new Map();
  for (const session of activeSessions) {
    const existing = activeByDay.get(session.workout_day_id);
    if (!existing || session.started_at < existing.started_at) {
      activeByDay.set(session.workout_day_id, session);
    }
  }

  const completedDayIds = new Set(
    completedSessions
      .filter((session) => {
        if (!session.completed_at) return false;
        const completedDate = localDateKey(new Date(session.completed_at));
        return completedDate >= weekStart && completedDate < weekEnd;
      })
      .map((session) => session.workout_day_id),
  );

  return { activeByDay, completedDayIds };
}

export function isLegacyWorkoutDayComplete({
  completedDayIds,
  workoutDayId,
  activeSession,
}) {
  return !activeSession && completedDayIds.has(workoutDayId);
}

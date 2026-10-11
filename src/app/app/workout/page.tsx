import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { WorkoutEngine } from "@/components/workout/workout-engine";
import { RebuiltWorkoutExperience } from "@/components/workout/rebuilt-workout-live-local";
import {
  MissedWorkoutPicker,
  type MissedWorkoutOption,
} from "@/components/workout/missed-workout-picker";
import type {
  LoggedSet,
  PreviousSet,
  WorkoutExercise,
  WorkoutSession,
} from "@/components/workout/types";
import { createClient } from "@/lib/supabase/server";
import { addDaysToDateKey, localDateKey, localDayOfWeek, localWeekdayLabel, localWeekStart } from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";
import {
  isLegacyWorkoutDayComplete,
  legacySessionsForCalendarWeek,
} from "@/lib/legacy-workout-session-logic.mjs";

type WorkoutDay = {
  id: string;
  day_of_week: number;
  name: string;
  order_index: number;
  workout_exercises: WorkoutExercise[];
};
type Program = {
  id: string;
  name: string;
  duration_weeks: number;
  created_at: string;
  workout_days: WorkoutDay[];
};
type PreviousRow = { workout_exercise_id: string; sets: PreviousSet[] };
type SessionRow = {
  id: string;
  workout_day_id: string;
  started_at: string;
  completed_at: string | null;
};
function currentWeek(createdAt: string, duration: number) {
  return Math.max(
    1,
    Math.min(
      duration,
      Math.floor((Date.now() - new Date(createdAt).getTime()) / 604800000) + 1,
    ),
  );
}
function calendarPosition(dayOfWeek: number) {
  return (dayOfWeek + 6) % 7;
}
const weekdayLabels = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export default async function WorkoutPage({
  searchParams,
}: {
  searchParams: Promise<{ reschedule?: string | string[] }>;
}) {
  const now = new Date();
  const timeZone = await userTrainingTimeZone();
  if (isRebuiltTrainingRolloutEnabled()) {
    return <RebuiltWorkoutExperience scheduledDate={localDateKey(timeZone, now)} scheduledWeekday={localDayOfWeek(timeZone, now)} scheduledWeekdayLabel={localWeekdayLabel(timeZone, now)} />;
  }
  const supabase = await createClient();
  const { data: programData, error: programError } = await supabase
    .from("programs")
    .select(
      "id, name, duration_weeks, created_at, workout_days(id, day_of_week, name, order_index, workout_exercises(id, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, intensity_technique, intensity_note, notes, superset_group, progression_increment, default_working_weight, is_active, exercises(name, category)))",
    )
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (programError)
    return (
      <EmptyState
        title="Training data is unavailable"
        description="We couldn’t load your program. Check your connection and try again."
      />
    );
  const program = programData as Program | null;
  if (!program)
    return (
      <div className="space-y-7">
        <PageHeader
          eyebrow="WORKOUT"
          title="Your workout space"
          description="Install your program from Home to begin."
        />
        <EmptyState
          title="No program installed"
          description="Your 12-week program needs to be installed before you can start a workout."
        />
      </div>
    );
  const week = currentWeek(program.created_at, program.duration_weeks);
  const today = program.workout_days.find(
    (item) => item.day_of_week === localDayOfWeek(timeZone, now),
  );
  const isRestDay = !today || today.name === "REST";
  const params = await searchParams;
  const requestedReschedule =
    typeof params.reschedule === "string" ? params.reschedule : undefined;
  const weekStart = localWeekStart(timeZone, now);
  const weekEnd = addDaysToDateKey(weekStart, 7);
  const completedLookback = new Date(
    now.getTime() - 14 * 24 * 60 * 60 * 1000,
  ).toISOString();
  const [{ data: activeSessionData }, { data: completedSessionData }] =
    await Promise.all([
      supabase
        .from("workout_sessions")
        .select("id, workout_day_id, started_at, completed_at")
        .is("completed_at", null),
      supabase
        .from("workout_sessions")
        .select("id, workout_day_id, started_at, completed_at")
        .not("completed_at", "is", null)
        .gte("completed_at", completedLookback),
    ]);
  const { activeByDay, completedDayIds } = legacySessionsForCalendarWeek({
    activeSessions: (activeSessionData || []) as SessionRow[],
    completedSessions: (completedSessionData || []) as SessionRow[],
    weekStart,
    weekEnd,
    localDateKey: (value: Date) => localDateKey(timeZone, value),
  });
  const pastWorkoutDays = program.workout_days.filter(
    (day) =>
      day.name !== "REST" &&
      calendarPosition(day.day_of_week) <
        calendarPosition(localDayOfWeek(timeZone, now)),
  );
  const activeMissedDays = pastWorkoutDays.filter((day) =>
    activeByDay.has(day.id),
  );
  const missedDays = pastWorkoutDays.filter(
    (day) => !activeByDay.has(day.id) && !completedDayIds.has(day.id),
  );
  const selectableDays = activeMissedDays.length
    ? activeMissedDays
    : missedDays;
  const missedOptions: MissedWorkoutOption[] = selectableDays.map((day) => ({
    id: day.id,
    name: day.name,
    scheduledLabel: weekdayLabels[day.day_of_week],
    inProgress: activeByDay.has(day.id),
  }));
  const selectedRescheduledDay =
    isRestDay && requestedReschedule
      ? selectableDays.find((day) => day.id === requestedReschedule)
      : undefined;
  if (isRestDay && !selectedRescheduledDay)
    return (
      <div className="space-y-7">
        <PageHeader
          eyebrow={"WEEK " + week}
          title="Rest & recover"
          description="There is no programmed lifting session today."
        />
        <EmptyState
          title="Recovery day"
          description="Your next scheduled workout will be ready here when it is time to train."
        />
        <MissedWorkoutPicker workouts={missedOptions} />
      </div>
    );
  const day = selectedRescheduledDay || today;
  if (!day) return null;
  const session = (activeByDay.get(day.id) || null) as WorkoutSession | null;
  const completedThisWeek =
    !selectedRescheduledDay &&
    isLegacyWorkoutDayComplete({
      completedDayIds,
      workoutDayId: day.id,
      activeSession: session,
    });
  if (completedThisWeek)
    return (
      <div className="space-y-7">
        <PageHeader
          eyebrow={"WEEK " + week}
          title={day.name}
          description="This scheduled workout is already complete for the current programme week."
        />
        <EmptyState
          title="Workout complete"
          description="Your completed session is available in History. The programme calendar remains unchanged."
        />
      </div>
    );
  const exercises = [
    ...(day.workout_exercises || []).filter((exercise) => exercise.is_active),
  ].sort((a, b) => a.order_index - b.order_index);
  const { data: previousRows } = await supabase.rpc(
    "previous_workout_performance",
    { p_workout_day_id: day.id },
  );
  let logs: LoggedSet[] = [];
  if (session) {
    const { data: logData } = await supabase
      .from("set_logs")
      .select("id, workout_exercise_id, set_number, weight, reps, rir_actual")
      .eq("workout_session_id", session.id)
      .order("set_number");
    logs = (logData || []) as LoggedSet[];
  }
  const previous = Object.fromEntries(
    ((previousRows || []) as PreviousRow[]).map((row) => [
      row.workout_exercise_id,
      row.sets,
    ]),
  );
  return (
    <WorkoutEngine
      programName={program.name}
      weekNumber={week}
      workoutDayId={day.id}
      workoutName={day.name}
      scheduledDayLabel={weekdayLabels[day.day_of_week]}
      rescheduled={Boolean(selectedRescheduledDay)}
      exercises={exercises}
      initialSession={session}
      initialLogs={logs}
      previous={previous}
    />
  );
}

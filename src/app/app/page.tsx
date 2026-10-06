import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress-bar";
import { StatCard } from "@/components/ui/stat-card";
import { ProgramInstaller } from "@/components/app/program-installer";
import { createClient } from "@/lib/supabase/server";
import { trainingStreak } from "@/lib/training-intelligence";
import { canUseTrainingAnalyst } from "@/lib/training-analyst";
import { TrainingAnalystCard } from "@/components/app/training-analyst-card";
import {
  WeeklyTrainingOverview,
  type WeeklyWorkout,
} from "@/components/app/weekly-training-overview";
import {
  addDaysToDateKey,
  localDateKey,
  localDayOfWeek,
  localWeekdayLabel,
  localWeekStart,
} from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";
type WorkoutDay = {
  id: string;
  day_of_week: number;
  name: string;
  order_index: number;
  workout_exercises: { id: string; is_active: boolean }[];
};
type Program = {
  id: string;
  name: string;
  duration_weeks: number;
  created_at: string;
  workout_days: WorkoutDay[];
};
type CompletedSession = { workout_day_id: string; completed_at: string | null };
type MuscleSession = {
  muscle_name: string;
  performed_at: string;
  direct_sets: number;
  logged_volume: number;
};
function weekNumber(createdAt: string, duration: number) {
  const elapsed = Math.floor(
    (Date.now() - new Date(createdAt).getTime()) / 604800000,
  );
  return Math.max(1, Math.min(duration, elapsed + 1));
}
function calendarPosition(dayOfWeek: number) {
  return (dayOfWeek + 6) % 7;
}
export default async function AppHomePage() {
  const supabase = await createClient();
  const { data: programData } = await supabase
    .from("programs")
    .select(
      "id, name, duration_weeks, created_at, workout_days(id, day_of_week, name, order_index, workout_exercises(id, is_active))",
    )
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const program = programData as Program | null;
  const now = new Date();
  const timeZone = await userTrainingTimeZone();
  const localDay = localDayOfWeek(timeZone, now);
  const weekStart = localWeekStart(timeZone, now);
  const weekEnd = addDaysToDateKey(weekStart, 7);
  const sessionLookback = new Date(
    now.getTime() - 14 * 24 * 60 * 60 * 1000,
  ).toISOString();
  const currentWeek = program
    ? weekNumber(program.created_at, program.duration_weeks)
    : null;
  const today = program?.workout_days.find(
    (day) => day.day_of_week === localDay,
  );
  const isRest = !today || today.name === "REST";
  const [
    { data: bodyweight },
    { data: records },
    { data: activeSession },
    { data: recentSessions },
    { data: streakSessions },
    { data: weeklySessions },
    { data: muscleSessions },
  ] = await Promise.all([
    supabase
      .from("bodyweight_logs")
      .select("weight, recorded_at")
      .order("recorded_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.rpc("analytics_personal_records"),
    today
      ? supabase
          .from("workout_sessions")
          .select("id, completed_at")
          .eq("workout_day_id", today.id)
          .is("completed_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("workout_sessions")
      .select("id, completed_at, workout_days(name)")
      .not("completed_at", "is", null)
      .order("completed_at", { ascending: false })
      .limit(3),
    supabase
      .from("workout_sessions")
      .select("completed_at")
      .not("completed_at", "is", null)
      .order("completed_at", { ascending: false })
      .limit(90),
    supabase
      .from("workout_sessions")
      .select("workout_day_id, completed_at")
      .not("completed_at", "is", null)
      .gte("completed_at", sessionLookback),
    supabase.rpc("analytics_muscle_exercise_sessions"),
  ]);
  const completedThisWeek = (
    (weeklySessions || []) as CompletedSession[]
  ).filter((session) => {
    if (!session.completed_at) return false;
    const date = localDateKey(timeZone, new Date(session.completed_at));
    return date >= weekStart && date < weekEnd;
  });
  const completedDayIds = new Set(
    completedThisWeek.map((session) => session.workout_day_id),
  );
  const workoutDaysById = new Map(
    (program?.workout_days || []).map((day) => [day.id, day]),
  );
  const scheduledCompletedDayIds = new Set(
    completedThisWeek
      .filter((session) => {
        const day = workoutDaysById.get(session.workout_day_id);
        return (
          day &&
          session.completed_at &&
          localDayOfWeek(timeZone, new Date(session.completed_at)) ===
            day.day_of_week
        );
      })
      .map((session) => session.workout_day_id),
  );
  const rescheduledNamesByActualDay = completedThisWeek.reduce<
    Record<number, string[]>
  >((result, session) => {
    const day = workoutDaysById.get(session.workout_day_id);
    if (!day || !session.completed_at) return result;
    const actualDay = localDayOfWeek(timeZone, new Date(session.completed_at));
    if (actualDay !== day.day_of_week)
      result[actualDay] = [...(result[actualDay] || []), day.name];
    return result;
  }, {});
  const plannedDays = (program?.workout_days || []).filter(
    (day) =>
      day.name !== "REST" &&
      day.workout_exercises.some((exercise) => exercise.is_active),
  );
  const completedWorkouts = plannedDays.filter((day) =>
    completedDayIds.has(day.id),
  ).length;
  const todayCompleted = Boolean(
    today && scheduledCompletedDayIds.has(today.id),
  );
  const weekWorkouts: WeeklyWorkout[] = (program?.workout_days || []).map(
    (day) => {
      const isWorkout =
        day.name !== "REST" &&
        day.workout_exercises.some((exercise) => exercise.is_active);
      if (!isWorkout)
        return {
          id: day.id,
          dayOfWeek: day.day_of_week,
          name: day.name,
          status: rescheduledNamesByActualDay[day.day_of_week]?.length
            ? "rescheduled"
            : "rest",
          rescheduledNames: rescheduledNamesByActualDay[day.day_of_week],
        };
      if (scheduledCompletedDayIds.has(day.id))
        return {
          id: day.id,
          dayOfWeek: day.day_of_week,
          name: day.name,
          status: "completed",
        };
      if (day.id === today?.id && activeSession)
        return {
          id: day.id,
          dayOfWeek: day.day_of_week,
          name: day.name,
          status: "in-progress",
        };
      return {
        id: day.id,
        dayOfWeek: day.day_of_week,
        name: day.name,
        status:
          calendarPosition(day.day_of_week) < calendarPosition(localDay)
            ? "missed"
            : "scheduled",
      };
    },
  );
  const weeklyMuscleRows = ((muscleSessions || []) as MuscleSession[]).filter(
    (row) => {
      const date = localDateKey(timeZone, new Date(row.performed_at));
      return date >= weekStart && date < weekEnd;
    },
  );
  const directSets = Object.values(
    weeklyMuscleRows.reduce<
      Record<string, { name: string; directSets: number }>
    >((summary, row) => {
      const current = summary[row.muscle_name] || {
        name: row.muscle_name,
        directSets: 0,
      };
      current.directSets += Number(row.direct_sets);
      summary[row.muscle_name] = current;
      return summary;
    }, {}),
  ).sort((a, b) => b.directSets - a.directSets || a.name.localeCompare(b.name));
  const loggedVolume = weeklyMuscleRows.reduce(
    (total, row) => total + Number(row.logged_volume),
    0,
  );
  const recentRecord = (records || [])[0] as
    { exercise_name: string } | undefined;
  const recent = (recentSessions || []) as {
    id: string;
    completed_at: string;
    workout_days: { name: string } | { name: string }[] | null;
  }[];
  const streak = trainingStreak(
    ((streakSessions || []) as { completed_at: string }[]).map(
      (session) => session.completed_at,
    ),
  );
  const workoutStatus = activeSession
    ? "IN PROGRESS"
    : todayCompleted
      ? "COMPLETED"
      : "SCHEDULED";
  const hasMissedWorkout = weekWorkouts.some(
    (workout) => workout.status === "missed",
  );
  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <PageHeader
        eyebrow="TRAINING DASHBOARD"
        title="Train with intent."
        description="Today’s work, clear progress, and your next best action."
      />
      {!program ? (
        <Card>
          <EmptyState
            title="Your program is ready to install"
            description="Install your prescribed 12-week hypertrophy plan to see today’s training."
          />
          <div className="mt-4 flex justify-center">
            <ProgramInstaller />
          </div>
        </Card>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <Card className="relative overflow-hidden border-lime-300/15 bg-gradient-to-br from-lime-300/[0.09] to-white/[0.02]">
              <div className="absolute right-0 top-0 h-40 w-40 rounded-full bg-lime-300/[0.08] blur-3xl" />
              <p className="text-xs font-bold tracking-[0.16em] text-lime-300">
                TODAY · {localWeekdayLabel(timeZone, now).toUpperCase()}
              </p>
              <div className="relative mt-3 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight">
                    {isRest ? "Rest & recover" : today.name}
                  </h2>
                  <p className="mt-2 text-sm text-zinc-400">
                    {isRest
                      ? "No programmed lifting today. Recovery is part of the plan."
                      : `${today.workout_exercises.filter((exercise) => exercise.is_active).length} exercises · about ${Math.max(35, today.workout_exercises.filter((exercise) => exercise.is_active).length * 9)}–${Math.max(50, today.workout_exercises.filter((exercise) => exercise.is_active).length * 12)} min`}
                  </p>
                  <p className="mt-3 text-xs font-bold tracking-wide text-zinc-500">
                    {isRest ? "RECOVERY DAY" : workoutStatus}
                  </p>
                </div>
                {isRest ? (
                  <div className="flex flex-col items-start gap-3 sm:items-end">
                    <Badge className="w-fit">RECOVERY DAY</Badge>
                    <Link
                      href="/app/workout"
                      className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] px-4 text-sm font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-300/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090b0f] sm:w-auto"
                    >
                        {hasMissedWorkout
                          ? "Train missed workout →"
                          : "Workout options →"}
                    </Link>
                  </div>
                ) : (
                  <Link
                    href={todayCompleted ? "/app/history" : "/app/workout"}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-lime-300 px-4 text-sm font-semibold text-zinc-950 transition-colors hover:bg-lime-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-300/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090b0f] sm:w-auto"
                  >
                      {activeSession
                        ? "Continue Workout →"
                        : todayCompleted
                          ? "View History →"
                          : "Start Workout →"}
                  </Link>
                )}
              </div>
            </Card>
            <Card>
              <p className="text-xs font-bold tracking-[0.14em] text-zinc-500">
                CURRENT PROGRAM
              </p>
              <h2 className="mt-2 text-lg font-semibold tracking-tight">
                {program.name}
              </h2>
              <p className="mt-1 text-sm text-zinc-400">
                Week {currentWeek} of {program.duration_weeks}
              </p>
              <div className="mt-5">
                <ProgressBar
                  value={(currentWeek! / program.duration_weeks) * 100}
                  label={
                    currentWeek + " / " + program.duration_weeks + " weeks"
                  }
                />
              </div>
            </Card>
          </div>
          <WeeklyTrainingOverview
            workouts={weekWorkouts}
            plannedWorkouts={plannedDays.length}
            completedWorkouts={completedWorkouts}
            directSets={directSets}
            loggedVolume={loggedVolume}
          />
        </>
      )}
      <section>
        <h2 className="mb-4 text-sm font-semibold tracking-wide text-zinc-300">
          TRAINING SNAPSHOT
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard
            label="Bodyweight"
            value={
              bodyweight ? Number(bodyweight.weight).toFixed(1) + " kg" : "—"
            }
            detail={bodyweight ? "Latest check-in" : "No check-ins yet"}
          />
          <StatCard
            label="This week"
            value={
              program ? `${completedWorkouts} / ${plannedDays.length}` : "—"
            }
            detail="Completed workouts"
          />
          <StatCard
            label="Training streak"
            value={streak ? streak + " day" + (streak === 1 ? "" : "s") : "—"}
            detail={streak ? "Consecutive days" : "No active streak"}
          />
          <StatCard
            label="Latest PR"
            value={recentRecord ? "Tracked" : "—"}
            detail={
              recentRecord
                ? recentRecord.exercise_name
                : "Your first PR will appear here"
            }
          />
        </div>
      </section>
      <section className="grid gap-5 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold tracking-[0.14em] text-zinc-500">
                RECENT ACTIVITY
              </p>
              <h2 className="mt-1 text-lg font-semibold">Completed workouts</h2>
            </div>
            <Link
              href="/app/history"
              className="text-sm text-lime-200 hover:text-lime-100"
            >
              History →
            </Link>
          </div>
          {recent.length ? (
            <div className="mt-4 space-y-3">
              {recent.map((session) => {
                const day = Array.isArray(session.workout_days)
                  ? session.workout_days[0]
                  : session.workout_days;
                return (
                  <Link
                    key={session.id}
                    href={`/app/history/${session.id}`}
                    className="flex items-center justify-between rounded-xl border border-white/[0.07] px-3 py-3 transition hover:border-lime-300/20"
                  >
                    <span className="text-sm font-medium">
                      {day?.name || "Workout"}
                    </span>
                    <span className="text-xs text-zinc-500">
                      {new Intl.DateTimeFormat("en", {
                        month: "short",
                        day: "numeric",
                        timeZone,
                      }).format(new Date(session.completed_at))}
                    </span>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-white/[0.08] px-3 py-3 text-sm leading-6 text-zinc-500">
              New here? Start today’s workout, log weight × reps and RIR, then
              complete it to build your history and progression baseline.
            </div>
          )}
        </Card>
        <div className="space-y-5">
          <Card>
            <p className="text-xs font-bold tracking-[0.14em] text-zinc-500">
              TRAINING INSIGHT
            </p>
            <h2 className="mt-1 text-lg font-semibold">
              Keep the signal clear
            </h2>
            <p className="mt-3 text-sm leading-6 text-zinc-400">
              Log weight, reps, and RIR for each working set. RIR means reps in
              reserve; your progression feedback uses those entries and
              programmed targets—never guesses.
            </p>
            <div className="mt-4 flex gap-3">
              <Link
                href="/app/progress"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] px-4 text-sm font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-300/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090b0f]"
              >
                View Progress
              </Link>
              <Link
                href="/app/history"
                className="inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-300/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090b0f]"
              >
                View History
              </Link>
            </div>
          </Card>
          <TrainingAnalystCard available={canUseTrainingAnalyst()} />
        </div>
      </section>
    </div>
  );
}

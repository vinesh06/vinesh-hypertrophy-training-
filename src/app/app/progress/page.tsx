import { BodyweightCard } from "@/components/analytics/bodyweight-card";
import { PRList } from "@/components/analytics/pr-list";
import { StrengthSection } from "@/components/analytics/strength-section";
import { TrainingConsistencyCard, type ConsistencyWeek } from "@/components/analytics/training-consistency-card";
import { ExerciseTrendCard } from "@/components/analytics/exercise-trend-card";
import { MuscleVolumeCard, type MuscleVolumeSummary } from "@/components/analytics/muscle-volume-card";
import { PersonalRecordsCard } from "@/components/analytics/personal-records-card";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { addDaysToDateKey, localDateKey, localWeekStart, shortDate } from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";
import { createClient } from "@/lib/supabase/server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";
import { loadActiveRebuiltProgramme, loadCompletedTrainingLog } from "@/lib/training-rebuild-data";
import { exerciseTrends, personalRecords, plannedWorkouts, planSessions, weeklyConsistency } from "@/lib/rebuilt-progress-logic.mjs";
import { formatMuscleName } from "@/lib/rebuilt-muscle-progress-logic.mjs";

type Record = { exercise_name: string; max_weight: number; max_reps: number; estimated_1rm: number };
type ProgramDay = { day_of_week: number; name: string; workout_exercises: { is_active: boolean }[] };
type Program = { created_at: string; workout_days: ProgramDay[] };
type CompletedSession = { completed_at: string };
type RebuiltVolume = { muscle_name: string; contribution: "primary" | "secondary"; credited_sets: number };
type RebuiltQueryFailure = { label: string; error: { message?: string } | null | undefined };

function dayOfWeek(dateKey: string) { return new Date(`${dateKey}T00:00:00Z`).getUTCDay(); }
function countScheduledDays(start: string, end: string, workoutDays: Set<number>) {
  if (start > end) return 0;
  let total = 0;
  for (let date = start; date <= end; date = addDaysToDateKey(date, 1)) if (workoutDays.has(dayOfWeek(date))) total += 1;
  return total;
}

export default async function ProgressPage() {
  const supabase = await createClient();
  const rebuiltEnabled = isRebuiltTrainingRolloutEnabled();
  const timeZone = await userTrainingTimeZone();
  const now = new Date(); const today = localDateKey(timeZone, now);
  const { data: programData } = await supabase.from("programs").select("created_at, workout_days(day_of_week, name, workout_exercises(is_active))").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const program = programData as Program | null;
  const programStart = program ? localDateKey(timeZone, new Date(program.created_at)) : today;
  const [{ data: bodyweight }, { data: records }, { data: sessions }] = await Promise.all([
    supabase.from("bodyweight_logs").select("weight, recorded_at").order("recorded_at").limit(100),
    supabase.rpc("analytics_personal_records"),
    program ? supabase.from("workout_sessions").select("completed_at").not("completed_at", "is", null).gte("completed_at", program.created_at) : Promise.resolve({ data: [] }),
  ]);
  const activeRebuiltResult = rebuiltEnabled
    ? await loadActiveRebuiltProgramme(supabase)
    : { data: null, error: null };
  const activePlan = activeRebuiltResult.data?.status === "active" ? activeRebuiltResult.data : null;
  const [trainingLogResult, rebuiltVolumeResult] = await Promise.all([
    activePlan ? loadCompletedTrainingLog(supabase) : Promise.resolve({ data: [], error: null }),
    activePlan ? supabase.rpc("training_muscle_volume", { p_from: activePlan.program.startDate, p_to: null }) : Promise.resolve({ data: [], error: null }),
  ]);
  const rebuiltFailure = ([
    { label: "active programme", error: activeRebuiltResult.error },
    { label: "training log", error: trainingLogResult.error },
    { label: "muscle volume", error: rebuiltVolumeResult.error },
  ] as RebuiltQueryFailure[]).find((result) => result.error);
  if (rebuiltFailure && process.env.NODE_ENV !== "production") {
    console.error(`[rebuilt-progress] ${rebuiltFailure.label} query failed`, rebuiltFailure.error?.message || "Unknown database error");
  }
  const workoutDays = new Set((program?.workout_days || []).filter((day) => day.name !== "REST" && day.workout_exercises.some((exercise) => exercise.is_active)).map((day) => day.day_of_week));
  const completedDates = ((sessions || []) as CompletedSession[]).map((session) => localDateKey(timeZone, new Date(session.completed_at)));
  const scheduled = countScheduledDays(programStart, today, workoutDays);
  const completed = completedDates.length;
  const currentWeekStart = localWeekStart(timeZone, now);
  const weeks: ConsistencyWeek[] = Array.from({ length: 6 }, (_, index) => {
    const weekStart = addDaysToDateKey(currentWeekStart, (index - 5) * 7); const weekEnd = addDaysToDateKey(weekStart, 6);
    const applicableStart = weekStart < programStart ? programStart : weekStart; const applicableEnd = weekEnd > today ? today : weekEnd;
    return { label: new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone }).format(new Date(`${weekStart}T12:00:00Z`)), completed: completedDates.filter((date) => date >= weekStart && date <= weekEnd).length, scheduled: countScheduledDays(applicableStart, applicableEnd, workoutDays) };
  });
  const trainingLog = activePlan ? planSessions(trainingLogResult.data || [], activePlan.slots) : [];
  const planned = activePlan ? plannedWorkouts({ slots: activePlan.slots, sessions: trainingLog, startDate: activePlan.program.startDate, today }) : [];
  const muscleTotals = new Map<string, MuscleVolumeSummary>();
  for (const row of (rebuiltVolumeResult.data || []) as unknown as RebuiltVolume[]) {
    const current = muscleTotals.get(row.muscle_name) || { name: formatMuscleName(row.muscle_name), directSets: 0, secondarySets: 0 };
    if (row.contribution === "primary") current.directSets += Number(row.credited_sets);
    else current.secondarySets += Number(row.credited_sets);
    muscleTotals.set(row.muscle_name, current);
  }
  const muscles = [...muscleTotals.values()].sort((left, right) => right.directSets - left.directSets || right.secondarySets - left.secondarySets);
  const sharedBodyweight = <BodyweightCard initialLogs={(bodyweight || []) as { weight: number; recorded_at: string }[]} />;
  const legacyTrainingMetrics = <><StrengthSection /><PRList records={(records || []) as Record[]} /><TrainingConsistencyCard completed={completed} scheduled={scheduled} weeks={weeks} /></>;
  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <PageHeader eyebrow="MY PROGRESS" title="Measured progress." description="Bodyweight, logged strength, personal records, and real programme adherence." />
      {!rebuiltEnabled ? (
        <div className="grid gap-5 lg:grid-cols-2">{sharedBodyweight}{legacyTrainingMetrics}</div>
      ) : (
        <>
          {sharedBodyweight}
          <section className="space-y-4">
            <div>
              <p className="text-xs font-bold tracking-[0.15em] text-zinc-500">CURRENT PLAN</p>
              <h2 className="mt-1 text-xl font-semibold">{activePlan?.program.name || "Training metrics"}</h2>
              {activePlan ? <p className="mt-1 text-sm text-zinc-500">Everything below counts only this plan, from {shortDate(activePlan.program.startDate)}.</p> : null}
            </div>
            {rebuiltFailure ? (
              <Card><p className="text-lg font-semibold">Progress is temporarily unavailable</p><p className="mt-2 text-sm leading-6 text-zinc-500">We couldn’t load your training analytics. Your workout data is unchanged; please try again shortly.</p></Card>
            ) : activePlan ? (
              <div className="grid gap-5 lg:grid-cols-2">
                <ExerciseTrendCard trends={exerciseTrends(trainingLog)} />
                <PersonalRecordsCard records={personalRecords(trainingLog).records} />
                <TrainingConsistencyCard completed={planned.filter((workout) => workout.completed).length} scheduled={planned.length} weeks={weeklyConsistency(planned).map((week) => ({ label: shortDate(week.weekStart), completed: week.completed, scheduled: week.scheduled }))} />
                <MuscleVolumeCard muscles={muscles} />
              </div>
            ) : (
              <p className="text-sm text-zinc-500">{activeRebuiltResult.data?.status === "unavailable" ? activeRebuiltResult.data.message : "Your programme will show analytics after it is installed."}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

import { BodyweightCard } from "@/components/analytics/bodyweight-card";
import { PRList } from "@/components/analytics/pr-list";
import { StrengthSection } from "@/components/analytics/strength-section";
import { TrainingConsistencyCard, type ConsistencyWeek } from "@/components/analytics/training-consistency-card";
import { RebuiltTrainingOverview } from "@/components/analytics/rebuilt-training-overview";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { addDaysToDateKey, localDateKey, localWeekStart } from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";
import { createClient } from "@/lib/supabase/server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";
import { loadV2RebuiltProgram, v2ProgrammeSelectionMessage } from "@/lib/training-rebuild-data";

type Record = { exercise_name: string; max_weight: number; max_reps: number; estimated_1rm: number };
type ProgramDay = { day_of_week: number; name: string; workout_exercises: { is_active: boolean }[] };
type Program = { created_at: string; workout_days: ProgramDay[] };
type CompletedSession = { completed_at: string };
type RebuiltRecord = { exercise_name: string; logging_unit: string; most_reps: number | null; best_estimated_1rm: number | null; lowest_assistance_kg: number | null };
type RebuiltVolume = { muscle_name: string; contribution: "primary" | "secondary"; credited_sets: number };
type RebuiltCompletedSession = { completed_at: string };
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
  const rebuiltProgramResult = rebuiltEnabled
    ? await loadV2RebuiltProgram(supabase)
    : { data: null, error: null };
  const hasActiveV2Programme = rebuiltProgramResult.data?.kind === "active";
  const [rebuiltRecordsResult, rebuiltVolumeResult, rebuiltSessionsResult] = await Promise.all([
    hasActiveV2Programme ? supabase.rpc("training_personal_records") : Promise.resolve({ data: [], error: null }),
    hasActiveV2Programme ? supabase.rpc("training_muscle_volume", { p_from: null, p_to: null }) : Promise.resolve({ data: [], error: null }),
    hasActiveV2Programme ? supabase.rpc("training_completed_sessions", { p_from: null, p_to: null }) : Promise.resolve({ data: [], error: null }),
  ]);
  const rebuiltFailure = ([
    { label: "active programme", error: rebuiltProgramResult.error },
    { label: "personal records", error: rebuiltRecordsResult.error },
    { label: "muscle volume", error: rebuiltVolumeResult.error },
    { label: "completed sessions", error: rebuiltSessionsResult.error },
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
  const rebuiltProgram = rebuiltProgramResult.data?.kind === "active" ? rebuiltProgramResult.data : null;
  const rebuiltSessions = (rebuiltSessionsResult.data || []) as unknown as RebuiltCompletedSession[];
  const rebuiltDays = new Set((rebuiltProgram?.slots || []).map((slot) => slot.weekday));
  const rebuiltPlanned = rebuiltProgram && rebuiltProgram.program.startDate <= today ? countScheduledDays(rebuiltProgram.program.startDate, today, rebuiltDays) : 0;
  const bodyweightValues = (bodyweight || []).map((entry) => Number(entry.weight)).filter(Number.isFinite);
  const muscleRows = (rebuiltVolumeResult.data || []) as unknown as RebuiltVolume[];
  const muscleTotals = new Map<string, { directSets: number; secondarySets: number }>();
  for (const row of muscleRows) {
    const current = muscleTotals.get(row.muscle_name) || { directSets: 0, secondarySets: 0 };
    if (row.contribution === "primary") current.directSets += Number(row.credited_sets);
    else current.secondarySets += Number(row.credited_sets);
    muscleTotals.set(row.muscle_name, current);
  }
  const rebuiltOverview = rebuiltProgram ? {
    bodyweight: { currentKg: bodyweightValues.at(-1) ?? null, previousKg: bodyweightValues.at(-2) ?? null },
    consistency: { completed: rebuiltSessions.length, planned: rebuiltPlanned },
    personalRecords: ((rebuiltRecordsResult.data || []) as unknown as RebuiltRecord[]).map((record) => ({
      exerciseName: record.exercise_name,
      detail: record.logging_unit === "assistance_kg" ? `${Number(record.lowest_assistance_kg).toFixed(1)} kg lowest assistance` : record.logging_unit === "bodyweight" ? `${record.most_reps ?? 0} reps` : record.best_estimated_1rm === null ? "Working-set record" : `${Number(record.best_estimated_1rm).toFixed(1)} kg estimated 1RM`,
    })),
    muscles: Array.from(muscleTotals, ([name, totals]) => ({ name, ...totals })),
  } : null;
  const sharedBodyweight = <BodyweightCard initialLogs={(bodyweight || []) as { weight: number; recorded_at: string }[]} />;
  const legacyTrainingMetrics = <><StrengthSection /><PRList records={(records || []) as Record[]} /><TrainingConsistencyCard completed={completed} scheduled={scheduled} weeks={weeks} /></>;
  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <PageHeader eyebrow="MY PROGRESS" title="Measured progress." description="Bodyweight, logged strength, personal records, and real programme adherence." />
      {rebuiltEnabled ? (
        <>
          <section className="space-y-4">
            <div>
              <p className="text-xs font-bold tracking-[0.15em] text-zinc-500">SHARED ATHLETE DATA</p>
              <h2 className="mt-1 text-xl font-semibold">Bodyweight</h2>
              <p className="mt-1 text-sm text-zinc-500">Bodyweight is shared across legacy and rebuilt training history.</p>
            </div>
            {sharedBodyweight}
          </section>
          <section className="space-y-4">
            <div>
              <p className="text-xs font-bold tracking-[0.15em] text-zinc-500">LEGACY PROGRAMME</p>
              <h2 className="mt-1 text-xl font-semibold">Legacy training metrics</h2>
              <p className="mt-1 text-sm text-zinc-500">Strength, personal records, and consistency below are calculated only from your legacy programme history.</p>
            </div>
            <div className="grid gap-5 lg:grid-cols-2">{legacyTrainingMetrics}</div>
          </section>
        </>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">{sharedBodyweight}{legacyTrainingMetrics}</div>
      )}
      {rebuiltEnabled ? (
        <section className="space-y-4">
          <div>
            <p className="text-xs font-bold tracking-[0.15em] text-sky-200">REBUILT PROGRAMME</p>
            <h2 className="mt-1 text-xl font-semibold">New training data</h2>
            <p className="mt-1 text-sm text-zinc-500">Shown separately from legacy programme analytics; no historical rows are copied or double-counted.</p>
          </div>
          {rebuiltFailure ? <Card><p className="text-lg font-semibold">Rebuilt progress is temporarily unavailable</p><p className="mt-2 text-sm leading-6 text-zinc-500">We couldn’t load one part of your rebuilt training analytics. Your workout data is unchanged; please try again shortly.</p></Card> : rebuiltOverview ? <RebuiltTrainingOverview data={rebuiltOverview} /> : <p className="text-sm text-zinc-500">{rebuiltProgramResult.data && rebuiltProgramResult.data.kind !== "active" ? v2ProgrammeSelectionMessage(rebuiltProgramResult.data) : "Your V2 programme will show analytics after it is installed."}</p>}
        </section>
      ) : null}
    </div>
  );
}

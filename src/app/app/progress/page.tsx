import { BodyweightCard } from "@/components/analytics/bodyweight-card";
import { PRList } from "@/components/analytics/pr-list";
import { StrengthSection } from "@/components/analytics/strength-section";
import { TrainingConsistencyCard, type ConsistencyWeek } from "@/components/analytics/training-consistency-card";
import { PageHeader } from "@/components/ui/page-header";
import { addDaysToDateKey, localDateKey, localWeekStart } from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";
import { createClient } from "@/lib/supabase/server";

type Record = { exercise_name: string; max_weight: number; max_reps: number; estimated_1rm: number };
type ProgramDay = { day_of_week: number; name: string; workout_exercises: { is_active: boolean }[] };
type Program = { created_at: string; workout_days: ProgramDay[] };
type CompletedSession = { completed_at: string };

function dayOfWeek(dateKey: string) { return new Date(`${dateKey}T00:00:00Z`).getUTCDay(); }
function countScheduledDays(start: string, end: string, workoutDays: Set<number>) {
  if (start > end) return 0;
  let total = 0;
  for (let date = start; date <= end; date = addDaysToDateKey(date, 1)) if (workoutDays.has(dayOfWeek(date))) total += 1;
  return total;
}

export default async function ProgressPage() {
  const supabase = await createClient();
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
  return <div className="mx-auto max-w-5xl space-y-7"><PageHeader eyebrow="MY PROGRESS" title="Measured progress." description="Bodyweight, logged strength, personal records, and real programme adherence." /><div className="grid gap-5 lg:grid-cols-2"><BodyweightCard initialLogs={(bodyweight || []) as { weight: number; recorded_at: string }[]} /><StrengthSection /><PRList records={(records || []) as Record[]} /><TrainingConsistencyCard completed={completed} scheduled={scheduled} weeks={weeks} /></div></div>;
}

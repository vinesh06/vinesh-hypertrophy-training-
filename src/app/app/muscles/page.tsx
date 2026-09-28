import { MuscleProgress } from "@/components/muscles/muscle-progress";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { localWeekStart } from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";

type WeeklyRow = { muscle_name: string; week_start: string; direct_sets: number; logged_volume: number; sessions: number; contributing_exercises: number };
type ExerciseSession = { muscle_name: string; exercise_id: string; exercise_name: string; session_id: string; performed_at: string; direct_sets: number; logged_volume: number; top_weight: number; top_reps: number; estimated_1rm: number };

export default async function MusclesPage() {
  const supabase = await createClient();
  const timeZone = await userTrainingTimeZone();
  const [{ data: weeklyRows, error: weeklyError }, { data: exerciseSessions, error: sessionError }] = await Promise.all([
    supabase.rpc("analytics_muscle_weekly"),
    supabase.rpc("analytics_muscle_exercise_sessions"),
  ]);
  return <div className="mx-auto max-w-6xl space-y-7"><PageHeader eyebrow="MUSCLE PROGRESS" title="Muscle Progress" description="Track how each muscle group is developing from your training data." /><MuscleProgress weeklyRows={(weeklyRows || []) as WeeklyRow[]} exerciseSessions={(exerciseSessions || []) as ExerciseSession[]} initialWeek={localWeekStart(timeZone)} loadError={Boolean(weeklyError || sessionError)} /></div>;
}

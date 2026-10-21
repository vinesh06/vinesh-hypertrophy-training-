import { MuscleProgress } from "@/components/muscles/muscle-progress";
import { RebuiltMuscleProgress, type RebuiltMuscleWeekRow } from "@/components/muscles/rebuilt-muscle-progress";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { localWeekStart } from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";
import { describeMuscleAnalyticsError, rebuiltMuscleWeekRows, rebuiltMuscleWeekStarts, rebuiltMuscleWeekWindow } from "@/lib/rebuilt-muscle-progress-logic.mjs";

type WeeklyRow = { muscle_name: string; week_start: string; direct_sets: number; logged_volume: number; sessions: number; contributing_exercises: number };
type ExerciseSession = { muscle_name: string; exercise_id: string; exercise_name: string; session_id: string; performed_at: string; direct_sets: number; logged_volume: number; top_weight: number; top_reps: number; estimated_1rm: number };
type RebuiltVolume = { muscle_name: string; contribution: "primary" | "secondary"; working_sets: number; credited_sets: number; external_load_volume: number; completed_sessions: number };
type RebuiltCompletedSession = { scheduled_for: string };

export default async function MusclesPage() {
  const supabase = await createClient();
  const timeZone = await userTrainingTimeZone();
  const initialWeek = localWeekStart(timeZone);
  const rebuiltEnabled = isRebuiltTrainingRolloutEnabled();
  const [{ data: weeklyRows, error: weeklyError }, { data: exerciseSessions, error: sessionError }, rebuiltResult] = await Promise.all([
    supabase.rpc("analytics_muscle_weekly"),
    supabase.rpc("analytics_muscle_exercise_sessions"),
    rebuiltEnabled
      ? Promise.all([
          supabase.rpc("training_completed_sessions", { p_from: null, p_to: null }),
          supabase.rpc("training_muscle_volume", rebuiltMuscleWeekWindow(initialWeek)),
        ])
      : Promise.resolve([{ data: [], error: null }, { data: [], error: null }] as const),
  ]);
  const [rebuiltSessionsResult, rebuiltInitialVolumeResult] = rebuiltResult;
  const rebuiltError = rebuiltSessionsResult.error || rebuiltInitialVolumeResult.error;
  const rebuiltLoadError = rebuiltError ? describeMuscleAnalyticsError(rebuiltError) : null;
  const rebuiltWeekStarts = rebuiltMuscleWeekStarts(initialWeek, (rebuiltSessionsResult.data || []) as RebuiltCompletedSession[]);
  const rebuiltRows = rebuiltMuscleWeekRows(initialWeek, (rebuiltInitialVolumeResult.data || []) as RebuiltVolume[]) as RebuiltMuscleWeekRow[];
  const legacyError = weeklyError || sessionError;
  const legacy = <MuscleProgress weeklyRows={(weeklyRows || []) as WeeklyRow[]} exerciseSessions={(exerciseSessions || []) as ExerciseSession[]} initialWeek={initialWeek} loadError={legacyError ? describeMuscleAnalyticsError(legacyError) : null} />;
  return <div className="mx-auto max-w-6xl space-y-7"><PageHeader eyebrow="MUSCLE PROGRESS" title="Muscle Progress" description="Track how each muscle group is developing from your training data." />
    {rebuiltEnabled ? <section className="space-y-4"><div><p className="text-xs font-bold tracking-[0.15em] text-zinc-500">LEGACY PROGRAMME</p><h2 className="mt-1 text-xl font-semibold">Legacy muscle progress</h2><p className="mt-1 text-sm text-zinc-500">Legacy analytics remain separate from rebuilt programme records.</p></div>{legacy}</section> : legacy}
    {rebuiltEnabled ? <section className="space-y-4"><div><p className="text-xs font-bold tracking-[0.15em] text-sky-200">REBUILT PROGRAMME</p><h2 className="mt-1 text-xl font-semibold">Rebuilt muscle progress</h2><p className="mt-1 text-sm text-zinc-500">Working sets only. Direct and secondary muscle credit are shown separately and are never merged into legacy analytics.</p></div><RebuiltMuscleProgress rows={rebuiltRows} initialWeek={initialWeek} availableWeeks={rebuiltWeekStarts} loadError={rebuiltLoadError} /></section> : null}
  </div>;
}

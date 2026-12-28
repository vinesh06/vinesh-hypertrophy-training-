import { RebuiltMuscleProgress, type RebuiltMuscleWeekRow } from "@/components/muscles/rebuilt-muscle-progress";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { localWeekStart } from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";
import { describeMuscleAnalyticsError, rebuiltMuscleWeekRows, rebuiltMuscleWeekStarts, rebuiltMuscleWeekWindow } from "@/lib/rebuilt-muscle-progress-logic.mjs";

type RebuiltVolume = { muscle_name: string; contribution: "primary" | "secondary"; working_sets: number; credited_sets: number; external_load_volume: number; completed_sessions: number };
type RebuiltCompletedSession = { scheduled_for: string };

const preloadedWeeks = 12;

export default async function MusclesPage() {
  const supabase = await createClient();
  const timeZone = await userTrainingTimeZone();
  const initialWeek = localWeekStart(timeZone);
  const rebuiltEnabled = isRebuiltTrainingRolloutEnabled();
  const sessionsResult = rebuiltEnabled
    ? await supabase.rpc("training_completed_sessions", { p_from: null, p_to: null })
    : { data: [], error: null };
  const weekStarts = rebuiltMuscleWeekStarts(initialWeek, (sessionsResult.data || []) as RebuiltCompletedSession[]);
  const loadedWeeks = rebuiltEnabled ? weekStarts.slice(0, preloadedWeeks) : [];
  const volumeResults = await Promise.all(loadedWeeks.map((week) => supabase.rpc("training_muscle_volume", rebuiltMuscleWeekWindow(week))));
  const error = sessionsResult.error || volumeResults.find((result) => result.error)?.error;
  const loadError = error ? describeMuscleAnalyticsError(error) : null;
  const rows = volumeResults.flatMap((result, index) => rebuiltMuscleWeekRows(loadedWeeks[index], (result.data || []) as RebuiltVolume[])) as RebuiltMuscleWeekRow[];
  return <div className="mx-auto max-w-6xl space-y-7"><PageHeader eyebrow="MUSCLE PROGRESS" title="Muscle Progress" description="Track muscle-group progress from eligible working sets, with direct and secondary credit shown separately." />
    {rebuiltEnabled
      ? <RebuiltMuscleProgress rows={rows} initialWeek={initialWeek} availableWeeks={weekStarts} preloadedWeeks={loadedWeeks} loadError={loadError} />
      : <Card><p className="text-sm text-amber-100">Muscle analytics are temporarily unavailable while the rebuilt-training rollout is disabled.</p></Card>}
  </div>;
}

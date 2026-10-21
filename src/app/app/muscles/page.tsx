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

export default async function MusclesPage() {
  const supabase = await createClient();
  const timeZone = await userTrainingTimeZone();
  const initialWeek = localWeekStart(timeZone);
  const rebuiltEnabled = isRebuiltTrainingRolloutEnabled();
  const [rebuiltSessionsResult, rebuiltInitialVolumeResult] = rebuiltEnabled
    ? await Promise.all([
        supabase.rpc("training_completed_sessions", { p_from: null, p_to: null }),
        supabase.rpc("training_muscle_volume", rebuiltMuscleWeekWindow(initialWeek)),
      ])
    : [{ data: [], error: null }, { data: [], error: null }] as const;
  const rebuiltError = rebuiltSessionsResult.error || rebuiltInitialVolumeResult.error;
  const rebuiltLoadError = rebuiltError ? describeMuscleAnalyticsError(rebuiltError) : null;
  const rebuiltWeekStarts = rebuiltMuscleWeekStarts(initialWeek, (rebuiltSessionsResult.data || []) as RebuiltCompletedSession[]);
  const rebuiltRows = rebuiltMuscleWeekRows(initialWeek, (rebuiltInitialVolumeResult.data || []) as RebuiltVolume[]) as RebuiltMuscleWeekRow[];
  return <div className="mx-auto max-w-6xl space-y-7"><PageHeader eyebrow="V2 MUSCLE PROGRESS" title="Muscle Progress" description="Track muscle-group progress from eligible V2 working sets, with direct and secondary credit shown separately." />
    {rebuiltEnabled
      ? <RebuiltMuscleProgress rows={rebuiltRows} initialWeek={initialWeek} availableWeeks={rebuiltWeekStarts} loadError={rebuiltLoadError} />
      : <Card><p className="text-sm text-amber-100">V2 muscle analytics are temporarily unavailable while the rebuilt-training rollout is disabled.</p></Card>}
  </div>;
}

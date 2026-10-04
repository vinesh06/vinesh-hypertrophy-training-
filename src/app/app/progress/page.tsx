import { BodyweightCard } from "@/components/analytics/bodyweight-card";
import { BodyMeasurementsCard } from "@/components/analytics/body-measurements-card";
import { PRList } from "@/components/analytics/pr-list";
import { StrengthSection } from "@/components/analytics/strength-section";
import { VolumeCard } from "@/components/analytics/volume-card";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";

type Volume = { week_number: number; week_start: string; total_volume: number };
type Record = {
  exercise_name: string;
  max_weight: number;
  max_reps: number;
  estimated_1rm: number;
};
export default async function ProgressPage() {
  const supabase = await createClient();
  const [
    { data: bodyweight },
    { data: measurements },
    { data: volume },
    { data: records },
  ] = await Promise.all([
    supabase
      .from("bodyweight_logs")
      .select("weight, recorded_at")
      .order("recorded_at")
      .limit(100),
    supabase
      .from("body_measurement_logs")
      .select("recorded_at, waist, chest, shoulders, arm, thigh, calf")
      .order("recorded_at")
      .limit(100),
    supabase.rpc("analytics_weekly_volume"),
    supabase.rpc("analytics_personal_records"),
  ]);
  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <PageHeader
        eyebrow="PROGRESS"
        title="Progress, made visible."
        description="Strength uses an estimated 1RM. Volume is your logged external load × reps."
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <BodyweightCard
          initialLogs={
            (bodyweight || []) as { weight: number; recorded_at: string }[]
          }
        />
        <StrengthSection />
        <BodyMeasurementsCard
          initialLogs={
            (measurements || []) as {
              recorded_at: string;
              waist: number | null;
              chest: number | null;
              shoulders: number | null;
              arm: number | null;
              thigh: number | null;
              calf: number | null;
            }[]
          }
        />
        <VolumeCard rows={(volume || []) as Volume[]} />
        <PRList records={(records || []) as Record[]} />
      </div>
    </div>
  );
}

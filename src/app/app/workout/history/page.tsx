import { notFound } from "next/navigation";
import { HistoricalWorkoutForm } from "@/components/workout/historical-workout-form";
import { addDaysToDateKey, localDateKey } from "@/lib/training-calendar";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";

/** This route is intentionally protected by the existing dual rebuilt rollout gate. */
export default function HistoricalWorkoutPage() {
  if (!isRebuiltTrainingRolloutEnabled()) notFound();
  const malaysiaToday = localDateKey("Asia/Kuala_Lumpur");
  return <HistoricalWorkoutForm malaysiaToday={malaysiaToday} latestHistoricalDate={addDaysToDateKey(malaysiaToday, -1)} />;
}

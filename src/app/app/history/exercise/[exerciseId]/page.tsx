import { notFound } from "next/navigation";
import { ExerciseHistory } from "@/components/history/exercise-history";
import { createClient } from "@/lib/supabase/server";
export default async function ExerciseHistoryPage({ params }: PageProps<"/app/history/exercise/[exerciseId]">) {
  const { exerciseId } = await params; const supabase = await createClient();
  const { data: exerciseData } = await supabase.from("exercises").select("id, name").eq("id", exerciseId).maybeSingle();
  if (!exerciseData) notFound();
  const { data } = await supabase.rpc("analytics_exercise_history", { p_exercise_id: exerciseId });
  return <div className="mx-auto max-w-3xl"><ExerciseHistory name={exerciseData.name} rows={(data || []) as never} /></div>;
}

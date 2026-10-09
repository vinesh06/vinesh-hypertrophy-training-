import { notFound, redirect } from "next/navigation";
import { RebuiltWorkoutExperience } from "@/components/workout/rebuilt-workout-live-local";
import { createClient } from "@/lib/supabase/server";
import { localDateKey, localDayOfWeek, localWeekdayLabel } from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";

export default async function LocalLiveRebuiltWorkoutPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/local/rebuilt-workout/live");
  const now = new Date();
  const timeZone = await userTrainingTimeZone();
  return <main className="min-h-screen bg-[#090b0f] px-4 py-8 text-white sm:px-6"><RebuiltWorkoutExperience scheduledDate={localDateKey(timeZone, now)} scheduledWeekday={localDayOfWeek(timeZone, now)} scheduledWeekdayLabel={localWeekdayLabel(timeZone, now)} /></main>;
}

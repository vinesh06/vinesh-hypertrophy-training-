import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { WorkoutHistoryCard } from "@/components/history/workout-history-card";
import { createClient } from "@/lib/supabase/server";

export default async function HistoryPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("workout_sessions").select("id, week_number, started_at, completed_at, workout_days(name), set_logs(id, workout_exercises(id))").not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(50);
  if (error) return <div className="space-y-7"><PageHeader eyebrow="HISTORY" title="Training history" description="Every completed session, in one focused timeline." /><EmptyState title="History is unavailable" description="We couldn’t load your completed workouts. Try again shortly." /></div>;
  const sessions = (data || []).map((session) => ({ ...session, workout_days: Array.isArray(session.workout_days) ? session.workout_days[0] || null : session.workout_days, set_logs: (session.set_logs || []).map((set) => ({ ...set, workout_exercises: Array.isArray(set.workout_exercises) ? set.workout_exercises[0] || null : set.workout_exercises })) }));
  return <div className="mx-auto max-w-3xl space-y-7"><PageHeader eyebrow="HISTORY" title="Training history" description="Completed sessions, newest first." />{sessions.length ? <div className="space-y-3">{sessions.map((session) => <WorkoutHistoryCard key={session.id} session={session as never} />)}</div> : <EmptyState title="No completed workouts yet" description="Complete your first workout to start building your history." />}</div>;
}

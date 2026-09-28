import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { WorkoutEngine } from "@/components/workout/workout-engine";
import type { LoggedSet, PreviousSet, WorkoutExercise, WorkoutSession } from "@/components/workout/types";
import { createClient } from "@/lib/supabase/server";
import { localDayOfWeek } from "@/lib/training-calendar";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";

type WorkoutDay = { id: string; day_of_week: number; name: string; order_index: number; workout_exercises: WorkoutExercise[] };
type Program = { id: string; name: string; duration_weeks: number; created_at: string; workout_days: WorkoutDay[] };
type PreviousRow = { workout_exercise_id: string; sets: PreviousSet[] };
function currentWeek(createdAt: string, duration: number) {
  return Math.max(1, Math.min(duration, Math.floor((Date.now() - new Date(createdAt).getTime()) / 604800000) + 1));
}

export default async function WorkoutPage() {
  const supabase = await createClient();
  const { data: programData, error: programError } = await supabase.from("programs").select("id, name, duration_weeks, created_at, workout_days(id, day_of_week, name, order_index, workout_exercises(id, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, intensity_technique, intensity_note, notes, superset_group, progression_increment, default_working_weight, is_active, exercises(name, category)))").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (programError) return <EmptyState title="Training data is unavailable" description="We couldn’t load your program. Check your connection and try again." />;
  const program = programData as Program | null;
  if (!program) return <div className="space-y-7"><PageHeader eyebrow="WORKOUT" title="Your workout space" description="Install your program from Home to begin." /><EmptyState title="No program installed" description="Your 12-week program needs to be installed before you can start a workout." /></div>;
  const now = new Date(); const timeZone = await userTrainingTimeZone(); const week = currentWeek(program.created_at, program.duration_weeks);
  const day = program.workout_days.find((item) => item.day_of_week === localDayOfWeek(timeZone, now));
  if (!day || day.name === "REST") return <div className="space-y-7"><PageHeader eyebrow={"WEEK " + week} title="Rest & recover" description="There is no programmed lifting session today." /><EmptyState title="Recovery day" description="Your next scheduled workout will be ready here when it is time to train." /></div>;
  const exercises = [...(day.workout_exercises || []).filter((exercise) => exercise.is_active)].sort((a, b) => a.order_index - b.order_index);
  const [{ data: activeSession }, { data: previousRows }] = await Promise.all([
    supabase.from("workout_sessions").select("id, started_at, completed_at").eq("workout_day_id", day.id).eq("week_number", week).is("completed_at", null).maybeSingle(),
    supabase.rpc("previous_workout_performance", { p_workout_day_id: day.id }),
  ]);
  const session = activeSession as WorkoutSession | null;
  let logs: LoggedSet[] = [];
  if (session) {
    const { data: logData } = await supabase.from("set_logs").select("id, workout_exercise_id, set_number, weight, reps, rir_actual").eq("workout_session_id", session.id).order("set_number");
    logs = (logData || []) as LoggedSet[];
  }
  const previous = Object.fromEntries(((previousRows || []) as PreviousRow[]).map((row) => [row.workout_exercise_id, row.sets]));
  return <WorkoutEngine programName={program.name} weekNumber={week} workoutDayId={day.id} workoutName={day.name} exercises={exercises} initialSession={session} initialLogs={logs} previous={previous} />;
}

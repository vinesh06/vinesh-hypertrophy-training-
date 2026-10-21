import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { WorkoutHistoryCard } from "@/components/history/workout-history-card";
import { createClient } from "@/lib/supabase/server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";

type LegacySession = Parameters<typeof WorkoutHistoryCard>[0]["session"];
type RebuiltSet = { id: string; set_kind: "warmup" | "working" };
type RebuiltExercise = { id: string; exercise_name_snapshot: string; skipped_at: string | null; skipped_reason: string | null; training_set_logs: RebuiltSet[] | null };
type RebuiltSession = { id: string; scheduled_for: string; occurred_on: string | null; started_at: string; completed_at: string; training_program_slots: { name: string } | { name: string }[] | null; training_session_exercises: RebuiltExercise[] | null };

function durationMinutes(startedAt: string, completedAt: string) {
  return Math.max(1, Math.round((new Date(completedAt).getTime() - new Date(startedAt).getTime()) / 60000));
}

function RebuiltHistoryCard({ session }: { session: RebuiltSession }) {
  const slot = Array.isArray(session.training_program_slots) ? session.training_program_slots[0] || null : session.training_program_slots;
  const exercises = session.training_session_exercises || [];
  const logs = exercises.flatMap((exercise) => exercise.training_set_logs || []);
  const workingSets = logs.filter((set) => set.set_kind === "working").length;
  const skipped = exercises.filter((exercise) => exercise.skipped_at).length;
  const occurrenceDate = session.occurred_on || session.scheduled_for;
  return <Link href={`/app/history/${session.id}`} className="block"><Card className="transition hover:border-sky-300/25 hover:bg-white/[0.055]"><div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-bold tracking-[0.16em] text-sky-200">REBUILT PROGRAMME</p><h2 className="mt-1 text-lg font-semibold">{slot?.name || "Training session"}</h2><p className="mt-2 text-sm text-zinc-400">{new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${occurrenceDate}T12:00:00Z`))}</p></div><Badge className="border-sky-300/15 bg-sky-300/10 text-sky-100">COMPLETED</Badge></div><p className="mt-4 text-sm text-zinc-500">{exercises.length} exercises · {workingSets} working sets{skipped ? ` · ${skipped} skipped` : ""} · {durationMinutes(session.started_at, session.completed_at)} min</p></Card></Link>;
}

export default async function HistoryPage() {
  const supabase = await createClient();
  const rebuiltEnabled = isRebuiltTrainingRolloutEnabled();
  const [legacyResult, rebuiltResult] = await Promise.all([
    supabase.from("workout_sessions").select("id, week_number, started_at, completed_at, workout_days(name), set_logs(id, workout_exercises(id))").not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(50),
    rebuiltEnabled ? supabase.from("training_sessions").select("id, scheduled_for, occurred_on, started_at, completed_at, training_program_slots(name), training_session_exercises(id, exercise_name_snapshot, skipped_at, skipped_reason, training_set_logs(id, set_kind))").not("completed_at", "is", null).order("scheduled_for", { ascending: false }).order("completed_at", { ascending: false }).limit(50) : Promise.resolve({ data: [], error: null }),
  ]);
  if (legacyResult.error && rebuiltResult.error) return <div className="space-y-7"><PageHeader eyebrow="HISTORY" title="Training history" description="Every completed session, in one focused timeline." /><EmptyState title="History is unavailable" description="We couldn’t load your completed workouts. Try again shortly." /></div>;
  const legacySessions = (legacyResult.data || []).map((session) => ({ ...session, workout_days: Array.isArray(session.workout_days) ? session.workout_days[0] || null : session.workout_days, set_logs: (session.set_logs || []).map((set) => ({ ...set, workout_exercises: Array.isArray(set.workout_exercises) ? set.workout_exercises[0] || null : set.workout_exercises })) }));
  const rebuiltSessions = ((rebuiltResult.data || []) as unknown as RebuiltSession[]).sort((left, right) => (right.occurred_on || right.scheduled_for).localeCompare(left.occurred_on || left.scheduled_for) || right.completed_at.localeCompare(left.completed_at));
  return <div className="mx-auto max-w-3xl space-y-7"><PageHeader eyebrow="HISTORY" title="Training history" description="Completed sessions remain labelled by their original training system." />{legacySessions.length || rebuiltSessions.length ? <div className="space-y-6">{legacySessions.length ? <section className="space-y-3"><p className="text-xs font-bold tracking-[0.15em] text-zinc-500">LEGACY PROGRAMME</p>{legacySessions.map((session) => <WorkoutHistoryCard key={session.id} session={session as LegacySession} />)}</section> : null}{rebuiltEnabled ? <section className="space-y-3"><p className="text-xs font-bold tracking-[0.15em] text-sky-200">REBUILT PROGRAMME</p>{rebuiltSessions.length ? rebuiltSessions.map((session) => <RebuiltHistoryCard key={session.id} session={session} />) : <EmptyState title="No rebuilt workouts completed" description="Completed rebuilt sessions will appear here without changing your legacy history." />}</section> : null}</div> : <EmptyState title="No completed workouts yet" description="Complete your first workout to start building your history." />}</div>;
}

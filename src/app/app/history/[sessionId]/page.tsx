import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";

type Set = { id: string; set_number: number; weight: number; reps: number; rir_actual: number | null; workout_exercises: { intensity_technique: string | null; intensity_note: string | null; exercises: { id: string; name: string } | null } | null };
type RebuiltSet = { id: string; set_kind: "warmup" | "working"; set_number: number; load_kg: number | null; assistance_kg: number | null; reps: number; rir_actual: number | null };
type RebuiltExercise = { id: string; exercise_name_snapshot: string; skipped_at: string | null; skipped_reason: string | null; training_set_logs: RebuiltSet[] | null };
type RebuiltSession = { occurred_on: string | null; scheduled_for: string; started_at: string; completed_at: string; training_program_slots: { name: string } | { name: string }[] | null; training_session_exercises: RebuiltExercise[] | null };

function formatRebuiltSet(set: RebuiltSet) {
  const load = set.assistance_kg !== null ? `${set.assistance_kg} kg assistance` : set.load_kg !== null ? `${set.load_kg} kg` : "Bodyweight";
  return `${load} × ${set.reps}${set.rir_actual !== null ? ` @ ${set.rir_actual} RIR` : ""}`;
}

function RebuiltSessionDetail({ session }: { session: RebuiltSession }) {
  const slot = Array.isArray(session.training_program_slots) ? session.training_program_slots[0] || null : session.training_program_slots;
  const exercises = session.training_session_exercises || [];
  const duration = Math.max(1, Math.round((new Date(session.completed_at).getTime() - new Date(session.started_at).getTime()) / 60000));
  const occurrenceDate = session.occurred_on || session.scheduled_for;
  return <div className="mx-auto max-w-3xl space-y-6"><PageHeader eyebrow="REBUILT PROGRAMME" title={slot?.name || "Training session"} description={new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${occurrenceDate}T12:00:00Z`)) + " · " + duration + " min"} />{exercises.map((exercise) => { const sets = exercise.training_set_logs || []; const working = sets.filter((set) => set.set_kind === "working"); const warmups = sets.filter((set) => set.set_kind === "warmup"); const skipped = Boolean(exercise.skipped_at); return <Card key={exercise.id}><div className="flex items-start justify-between gap-3"><div><p className="text-lg font-semibold">{exercise.exercise_name_snapshot}</p><p className="mt-1 text-xs text-zinc-500">Actual exercise performed</p></div><Badge className={skipped ? "border-amber-300/20 bg-amber-300/10 text-amber-100" : undefined}>{skipped ? "SKIPPED" : `${working.length} WORKING`}</Badge></div>{skipped ? <div className="mt-4 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] px-3 py-2 text-sm text-amber-100">Skipped{exercise.skipped_reason ? ` · ${exercise.skipped_reason}` : ""}. No training sets were recorded.</div> : <>{warmups.length ? <div className="mt-4"><p className="text-[10px] font-bold tracking-[0.14em] text-zinc-500">WARM-UPS</p><div className="mt-2 space-y-2">{warmups.sort((a, b) => a.set_number - b.set_number).map((set) => <p key={set.id} className="rounded-xl bg-black/20 px-3 py-2 text-sm text-zinc-400">{formatRebuiltSet(set)}</p>)}</div></div> : null}<div className="mt-4"><p className="text-[10px] font-bold tracking-[0.14em] text-lime-200">WORKING SETS</p><div className="mt-2 space-y-2">{working.sort((a, b) => a.set_number - b.set_number).map((set) => <p key={set.id} className="rounded-xl bg-black/20 px-3 py-2 text-sm text-zinc-200">{formatRebuiltSet(set)}</p>)}</div></div></>}</Card>; })}</div>;
}

export default async function SessionDetailPage({ params }: PageProps<"/app/history/[sessionId]">) {
  const { sessionId } = await params; const supabase = await createClient();
  const { data } = await supabase.from("workout_sessions").select("id, week_number, started_at, completed_at, workout_days(name), set_logs(id, set_number, weight, reps, rir_actual, workout_exercises(intensity_technique, intensity_note, exercises(id, name)))").eq("id", sessionId).not("completed_at", "is", null).maybeSingle();
  if (!data) {
    if (!isRebuiltTrainingRolloutEnabled()) notFound();
    const { data: rebuiltData } = await supabase.from("training_sessions").select("occurred_on, scheduled_for, started_at, completed_at, training_program_slots(name), training_session_exercises(id, exercise_name_snapshot, skipped_at, skipped_reason, training_set_logs(id, set_kind, set_number, load_kg, assistance_kg, reps, rir_actual))").eq("id", sessionId).not("completed_at", "is", null).maybeSingle();
    if (!rebuiltData) notFound();
    return <RebuiltSessionDetail session={rebuiltData as unknown as RebuiltSession} />;
  }
  const rawSession = data as unknown as { week_number: number; started_at: string; completed_at: string; workout_days: { name: string }[] | null; set_logs: { id: string; set_number: number; weight: number; reps: number; rir_actual: number | null; workout_exercises: { intensity_technique: string | null; intensity_note: string | null; exercises: { id: string; name: string }[] | null }[] | null }[] };
  const session = { ...rawSession, workout_days: Array.isArray(rawSession.workout_days) ? rawSession.workout_days[0] || null : rawSession.workout_days, set_logs: rawSession.set_logs.map((set) => ({ ...set, workout_exercises: Array.isArray(set.workout_exercises) ? set.workout_exercises[0] || null : set.workout_exercises })).map((set) => ({ ...set, workout_exercises: set.workout_exercises ? { ...set.workout_exercises, exercises: Array.isArray(set.workout_exercises.exercises) ? set.workout_exercises.exercises[0] || null : set.workout_exercises.exercises } : null })) } as { week_number: number; started_at: string; completed_at: string; workout_days: { name: string } | null; set_logs: Set[] };
  const duration = Math.max(1, Math.round((new Date(session.completed_at).getTime() - new Date(session.started_at).getTime()) / 60000));
  const groups = new Map<string, Set[]>(); session.set_logs.forEach((set) => { const key = set.workout_exercises?.exercises?.id || set.id; groups.set(key, [...(groups.get(key) || []), set]); });
  return <div className="mx-auto max-w-3xl space-y-6"><PageHeader eyebrow={"WEEK " + session.week_number} title={session.workout_days?.name || "Workout"} description={new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric" }).format(new Date(session.completed_at)) + " · " + duration + " min"} />{Array.from(groups.entries()).map(([exerciseId, sets]) => { const first = sets[0]; const exercise = first.workout_exercises?.exercises; return <Card key={exerciseId}><div className="flex items-start justify-between gap-3"><div><Link href={"/app/history/exercise/" + exerciseId} className="text-lg font-semibold hover:text-lime-200">{exercise?.name || "Exercise"}</Link>{first.workout_exercises?.intensity_technique ? <p className="mt-1 text-xs text-orange-200">INTENSITY · {first.workout_exercises.intensity_technique}{first.workout_exercises.intensity_note ? " — " + first.workout_exercises.intensity_note : ""}</p> : null}</div><Badge>{sets.length} SETS</Badge></div><div className="mt-4 space-y-2">{sets.sort((a, b) => a.set_number - b.set_number).map((set) => <p key={set.id} className="rounded-xl bg-black/20 px-3 py-2 text-sm text-zinc-300">{set.weight} kg × {set.reps}{set.rir_actual !== null ? " @ " + set.rir_actual + " RIR" : ""}</p>)}</div></Card>; })}</div>;
}

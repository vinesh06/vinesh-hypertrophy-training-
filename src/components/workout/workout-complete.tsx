import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { LoggedSet, WorkoutExercise, WorkoutSession } from "./types";

export function WorkoutComplete({ session, workoutName, exercises, logs, onReturn }: { session: WorkoutSession; workoutName: string; exercises: WorkoutExercise[]; logs: LoggedSet[]; onReturn: () => void }) {
  const minutes = Math.max(1, Math.round((new Date(session.completed_at || session.started_at).getTime() - new Date(session.started_at).getTime()) / 60000));
  const volume = logs.reduce((total, set) => total + set.weight * set.reps, 0);
  return <Card className="border-lime-300/20 bg-gradient-to-br from-lime-300/[0.12] to-white/[0.03] text-center"><p className="text-4xl">🎉</p><p className="mt-3 text-xs font-bold tracking-[0.18em] text-lime-200">WORKOUT COMPLETE</p><h1 className="mt-2 text-2xl font-semibold">{workoutName}</h1><div className="mt-6 grid grid-cols-3 gap-2 text-left"><div className="rounded-xl bg-black/20 p-3"><p className="text-[10px] text-zinc-500">DURATION</p><p className="mt-1 font-semibold">{minutes} min</p></div><div className="rounded-xl bg-black/20 p-3"><p className="text-[10px] text-zinc-500">EXERCISES</p><p className="mt-1 font-semibold">{exercises.length}/{exercises.length}</p></div><div className="rounded-xl bg-black/20 p-3"><p className="text-[10px] text-zinc-500">VOLUME</p><p className="mt-1 font-semibold">{Math.round(volume).toLocaleString()} kg</p></div></div><p className="mt-5 text-sm text-zinc-400">{logs.length} working sets saved. View Progress for estimated 1RM, logged external-load volume, and personal records.</p><Button onClick={onReturn} className="mt-6">Back to Dashboard</Button></Card>;
}

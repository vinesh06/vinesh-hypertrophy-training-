import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
type Session = { id: string; week_number: number; started_at: string; completed_at: string; workout_days: { name: string } | null; set_logs: { id: string; workout_exercises: { id: string } | null }[] };
export function WorkoutHistoryCard({ session }: { session: Session }) {
  const duration = Math.max(1, Math.round((new Date(session.completed_at).getTime() - new Date(session.started_at).getTime()) / 60000));
  const exercises = new Set(session.set_logs.map((set) => set.workout_exercises?.id).filter(Boolean)).size;
  return <Link href={"/app/history/" + session.id} className="block"><Card className="transition hover:border-lime-300/25 hover:bg-white/[0.055]"><div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-bold tracking-[0.16em] text-lime-300">WEEK {session.week_number}</p><h2 className="mt-1 text-lg font-semibold">{session.workout_days?.name || "Workout"}</h2><p className="mt-2 text-sm text-zinc-400">{new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric" }).format(new Date(session.completed_at))}</p></div><Badge>COMPLETED</Badge></div><p className="mt-4 text-sm text-zinc-500">{exercises} exercises · {session.set_logs.length} sets · {duration} min</p></Card></Link>;
}

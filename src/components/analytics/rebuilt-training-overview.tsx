import { Card } from "@/components/ui/card";

export type RebuiltTrainingOverviewData = {
  bodyweight: { currentKg: number | null; previousKg: number | null };
  consistency: { completed: number; planned: number };
  personalRecords: { exerciseName: string; detail: string }[];
  muscles: { name: string; directSets: number; secondarySets: number }[];
};

function formatWeightChange(current: number | null, previous: number | null) {
  if (current === null || previous === null) return "No prior check-in";
  const change = current - previous;
  return `${change > 0 ? "+" : ""}${change.toFixed(1)} kg from prior`;
}

/**
 * A query-free presentation layer for `training_sessions`, real PR queries,
 * bodyweight_logs and exercise_library_muscles after the 0010 adapter exists.
 */
export function RebuiltTrainingOverview({ data }: { data: RebuiltTrainingOverviewData }) {
  const rate = data.consistency.planned ? Math.round((data.consistency.completed / data.consistency.planned) * 100) : null;
  return <div className="grid gap-5 lg:grid-cols-2"><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">BODYWEIGHT</p><p className="mt-2 text-2xl font-semibold tabular-nums">{data.bodyweight.currentKg === null ? "No check-in" : `${data.bodyweight.currentKg.toFixed(1)} kg`}</p><p className="mt-1 text-sm text-zinc-500">{formatWeightChange(data.bodyweight.currentKg, data.bodyweight.previousKg)}</p></Card><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">TRAINING CONSISTENCY</p><p className="mt-2 text-2xl font-semibold tabular-nums">{data.consistency.completed} / {data.consistency.planned}</p><p className="mt-1 text-sm text-zinc-500">{rate === null ? "No planned sessions in this period." : `${rate}% of planned sessions completed`}</p></Card><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">EXERCISE RECORDS</p>{data.personalRecords.length ? <ul className="mt-3 space-y-2">{data.personalRecords.slice(0, 4).map((record) => <li key={`${record.exerciseName}-${record.detail}`} className="rounded-xl bg-black/20 px-3 py-2"><p className="text-sm font-medium text-zinc-100">{record.exerciseName}</p><p className="mt-0.5 text-xs text-zinc-500">{record.detail}</p></li>)}</ul> : <p className="mt-3 text-sm text-zinc-500">No working-set records yet.</p>}</Card><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">MUSCLE VOLUME</p><p className="mt-2 text-xs leading-5 text-zinc-500">Working sets only. Direct and secondary contributions remain separate.</p>{data.muscles.length ? <ul className="mt-3 space-y-2">{data.muscles.slice(0, 6).map((muscle) => <li key={muscle.name} className="flex items-center justify-between gap-3 rounded-xl bg-black/20 px-3 py-2"><span className="text-sm font-medium text-zinc-200">{muscle.name}</span><span className="shrink-0 text-xs text-zinc-500"><strong className="font-semibold text-zinc-300">{muscle.directSets}</strong> direct · {muscle.secondarySets} secondary</span></li>)}</ul> : <p className="mt-3 text-sm text-zinc-500">No completed working sets in this period.</p>}</Card></div>;
}

import { PreviousSet } from "./types";
export function PreviousPerformance({ sets }: { sets?: PreviousSet[] }) {
  if (!sets?.length) return <div className="mt-3 rounded-xl border border-dashed border-white/[0.08] px-3 py-2"><p className="text-[10px] font-bold tracking-[0.14em] text-zinc-500">PREVIOUS</p><p className="mt-1 text-xs text-zinc-500">No previous performance — this will become your baseline.</p></div>;
  return <div className="mt-3 rounded-xl bg-black/20 px-3 py-2"><p className="text-[10px] font-bold tracking-[0.14em] text-zinc-500">PREVIOUS</p><div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-300">{sets.map((set) => <span key={set.set_number}>{set.weight} kg × {set.reps}{set.rir_actual !== null ? " @ " + set.rir_actual + " RIR" : ""}</span>)}</div></div>;
}

import { PreviousSet } from "./types";

function compactWeight(weight: number) {
  return weight.toFixed(2).replace(/\.00$/, "");
}

export function PreviousPerformance({ sets }: { sets?: PreviousSet[] }) {
  if (!sets?.length) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-white/[0.1] bg-black/10 px-3 py-3">
        <p className="text-[10px] font-bold tracking-[0.14em] text-zinc-500">
          PREVIOUS PERFORMANCE
        </p>
        <p className="mt-1 text-xs leading-5 text-zinc-500">
          No previous result yet. Today establishes your baseline.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] font-bold tracking-[0.14em] text-zinc-500">
          PREVIOUS PERFORMANCE
        </p>
        <span className="text-[10px] font-medium text-zinc-600">
          {sets.length} {sets.length === 1 ? "set" : "sets"}
        </span>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {sets.map((set) => (
          <div
            key={set.set_number}
            className="flex min-w-0 items-baseline justify-between gap-3 rounded-lg bg-white/[0.035] px-2.5 py-2"
          >
            <span className="shrink-0 text-[10px] font-bold tracking-wide text-zinc-500">
              SET {set.set_number}
            </span>
            <span className="min-w-0 text-right text-xs font-medium text-zinc-200">
              {compactWeight(set.weight)} kg × {set.reps}
              {set.rir_actual !== null ? (
                <span className="font-normal text-zinc-500">
                  {" "}· {set.rir_actual} RIR
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

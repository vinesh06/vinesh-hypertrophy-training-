import { Card } from "@/components/ui/card";

export type MuscleVolumeSummary = { name: string; directSets: number; secondarySets: number };

function sets(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function MuscleVolumeCard({ muscles }: { muscles: MuscleVolumeSummary[] }) {
  return (
    <Card>
      <p className="text-xs font-semibold tracking-wide text-zinc-500">MUSCLE VOLUME</p>
      <h2 className="mt-1 text-lg font-semibold">Sets since this plan began</h2>
      {muscles.length ? (
        <ul className="mt-4 space-y-2">
          {muscles.slice(0, 8).map((muscle) => (
            <li key={muscle.name} className="flex items-center justify-between gap-3 text-sm">
              <span className="text-zinc-200">{muscle.name}</span>
              <span className="shrink-0 text-xs text-zinc-500"><strong className="font-semibold text-zinc-300">{sets(muscle.directSets)}</strong> direct · {sets(muscle.secondarySets)} secondary</span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-5 text-sm text-zinc-500">Complete a workout to see muscle volume.</p>}
    </Card>
  );
}

import { Card } from "@/components/ui/card";
import { ProgressChart } from "./progress-chart";
export function VolumeCard({ rows }: { rows: { week_number: number; week_start: string; total_volume: number }[] }) {
  const points = rows.map((row) => ({ label: "Week " + row.week_number, value: Number(row.total_volume) }));
  return <Card><p className="text-xs font-semibold tracking-wide text-zinc-500">WEEKLY VOLUME</p><h2 className="mt-1 text-lg font-semibold">Logged external load</h2><p className="mt-2 text-xs leading-5 text-zinc-500">Weight × reps. Useful for tracking logged work, not a direct measure of physiological stimulus.</p><div className="mt-4"><ProgressChart points={points} unit="kg" label="Weekly training volume" /></div></Card>;
}

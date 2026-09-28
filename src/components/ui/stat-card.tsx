import { Card } from "./card";
export function StatCard({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <Card className="min-h-28 p-4"><p className="text-xs font-medium text-zinc-500">{label}</p><p className="mt-3 text-xl font-semibold tracking-tight text-white">{value}</p>{detail ? <p className="mt-1 text-xs text-zinc-500">{detail}</p> : null}</Card>;
}

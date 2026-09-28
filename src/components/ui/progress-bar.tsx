export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const safeValue = Math.max(0, Math.min(value, 100));
  return <div className="space-y-2">{label ? <div className="flex justify-between text-xs text-zinc-500"><span>{label}</span><span>{Math.round(safeValue)}%</span></div> : null}<div className="h-2 overflow-hidden rounded-full bg-white/[0.07]"><div className="h-full rounded-full bg-gradient-to-r from-lime-300 to-emerald-300 transition-all" style={{ width: safeValue + "%" }} /></div></div>;
}

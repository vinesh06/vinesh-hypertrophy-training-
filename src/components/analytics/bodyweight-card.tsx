"use client";
import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProgressChart } from "./progress-chart";
import { createClient } from "@/lib/supabase/client";

type Bodyweight = { weight: number; recorded_at: string };
export function BodyweightCard({ initialLogs }: { initialLogs: Bodyweight[] }) {
  const [logs, setLogs] = useState(initialLogs); const [weight, setWeight] = useState(""); const [date, setDate] = useState(""); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const value = Number(weight); if (!Number.isFinite(value) || value <= 0 || value >= 500) return setError("Enter a bodyweight between 0 and 500 kg.");
    setSaving(true); setError(null);
    const recordedAt = date ? new Date(date + "T12:00:00").toISOString() : new Date().toISOString();
    const supabase = createClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) { setSaving(false); return setError("Your session has expired. Please log in again."); }
    const { data, error: insertError } = await supabase.from("bodyweight_logs").insert({ user_id: user.id, weight: value, recorded_at: recordedAt }).select("weight, recorded_at").single();
    setSaving(false); if (insertError) return setError("Could not save bodyweight. Please try again.");
    setLogs((current) => [...current, data as Bodyweight].sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime())); setWeight(""); setDate("");
  }
  const latest = logs[logs.length - 1]; const first = logs[0]; const previous = logs.length > 1 ? logs[logs.length - 2] : null; const change = latest && previous ? latest.weight - previous.weight : null; const overallChange = latest && first && latest !== first ? latest.weight - first.weight : null;
  const points = logs.map((log) => ({ label: new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(log.recorded_at)), value: Number(log.weight) }));
  return <Card><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold tracking-wide text-zinc-500">BODYWEIGHT</p><p className="mt-2 text-2xl font-semibold">{latest ? Number(latest.weight).toFixed(1) + " kg" : "—"}</p><p className="mt-1 text-xs text-zinc-500">{first ? `Started ${Number(first.weight).toFixed(1)} kg` : "Add a check-in to start your history"}</p></div>{overallChange !== null ? <p className={overallChange >= 0 ? "text-sm text-lime-300" : "text-sm text-orange-200"}>{overallChange >= 0 ? "+" : ""}{overallChange.toFixed(1)} kg<br /><span className="text-xs text-zinc-500">since first check-in</span></p> : change !== null ? <p className={change >= 0 ? "text-sm text-lime-300" : "text-sm text-orange-200"}>{change >= 0 ? "+" : ""}{change.toFixed(1)} kg</p> : null}</div>{logs.length ? <div className="mt-5"><ProgressChart points={points} label="Bodyweight history" /></div> : <p className="mt-5 text-sm text-zinc-500">Start logging bodyweight whenever a check-in is useful.</p>}<p className="mt-3 text-xs text-zinc-500">Trend reflects scale weight only; it does not infer body composition.</p><form onSubmit={save} className="mt-5 grid grid-cols-[1fr_1fr_auto] gap-2"><input aria-label="Bodyweight in kilograms" value={weight} onChange={(event) => setWeight(event.target.value)} inputMode="decimal" type="number" min="1" max="499.9" step="0.1" placeholder="kg" className="h-11 min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-lime-300/60" /><input aria-label="Bodyweight date" value={date} onChange={(event) => setDate(event.target.value)} type="date" className="h-11 min-w-0 rounded-xl border border-white/10 bg-black/20 px-2 text-sm text-white outline-none focus:border-lime-300/60" /><Button type="submit" loading={saving} className="px-3">Add</Button></form>{error ? <p role="alert" className="mt-2 text-xs text-red-300">{error}</p> : null}</Card>;
}

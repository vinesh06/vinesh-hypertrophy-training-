"use client";

import { useMemo, useState } from "react";
import { ProgressChart } from "@/components/analytics/progress-chart";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/client";
import { describeMuscleAnalyticsError, formatMuscleName, rebuiltMuscleWeekRows, rebuiltMuscleWeekWindow } from "@/lib/rebuilt-muscle-progress-logic.mjs";

export type RebuiltMuscleWeekRow = {
  weekStart: string;
  muscleName: string;
  contribution: "primary" | "secondary";
  workingSets: number;
  creditedSets: number;
  externalLoadVolume: number;
  completedSessions: number;
};

function label(dateKey: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${dateKey}T12:00:00Z`));
}

function displaySets(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

type RebuiltVolume = { muscle_name: string; contribution: "primary" | "secondary"; working_sets: number; credited_sets: number; external_load_volume: number; completed_sessions: number };

export function RebuiltMuscleProgress({ rows, initialWeek, availableWeeks, preloadedWeeks, loadError }: { rows: RebuiltMuscleWeekRow[]; initialWeek: string; availableWeeks: string[]; preloadedWeeks: string[]; loadError?: string | null }) {
  const [selectedWeek, setSelectedWeek] = useState(() => preloadedWeeks.find((week) => rows.some((row) => row.weekStart === week)) || initialWeek);
  const [loadedRows, setLoadedRows] = useState(rows);
  const [loadedWeekStarts, setLoadedWeekStarts] = useState(() => new Set(preloadedWeeks));
  const [loadingWeek, setLoadingWeek] = useState<string | null>(null);
  const [weekError, setWeekError] = useState<string | null>(null);
  const muscles = useMemo(() => Array.from(new Set(loadedRows.map((row) => row.muscleName))).sort(), [loadedRows]);
  const [selectedMuscle, setSelectedMuscle] = useState<string | null>(null);
  const muscle = selectedMuscle && muscles.includes(selectedMuscle) ? selectedMuscle : muscles[0] || null;
  const weeks = useMemo(() => Array.from(new Set([initialWeek, ...availableWeeks])).sort().reverse(), [initialWeek, availableWeeks]);
  const loadedWeeks = useMemo(() => new Set([...loadedWeekStarts, ...loadedRows.map((row) => row.weekStart)]), [loadedRows, loadedWeekStarts]);
  const weekRows = loadedRows.filter((row) => row.weekStart === selectedWeek);
  const summary = muscles.map((name) => {
    const muscleRows = weekRows.filter((row) => row.muscleName === name);
    return {
      name,
      direct: muscleRows.filter((row) => row.contribution === "primary").reduce((total, row) => total + row.creditedSets, 0),
      secondary: muscleRows.filter((row) => row.contribution === "secondary").reduce((total, row) => total + row.creditedSets, 0),
    };
  });
  const historyWeeks = weeks.filter((week) => loadedWeeks.has(week) && (week !== initialWeek || loadedRows.some((row) => row.weekStart === week))).slice().reverse();
  const selectedHistory = muscle ? historyWeeks.map((weekStart) => loadedRows.filter((row) => row.weekStart === weekStart && row.muscleName === muscle && row.contribution === "primary").reduce((total, row) => total + row.creditedSets, 0)) : [];
  const selectedSummary = summary.find((item) => item.name === muscle);

  async function selectWeek(weekStart: string) {
    setSelectedWeek(weekStart);
    setWeekError(null);
    if (loadedWeeks.has(weekStart)) return;
    setLoadingWeek(weekStart);
    const { data, error } = await createClient().rpc("training_muscle_volume", rebuiltMuscleWeekWindow(weekStart));
    setLoadingWeek(null);
    if (error) {
      setWeekError(describeMuscleAnalyticsError(error));
      return;
    }
    setLoadedWeekStarts((current) => new Set([...current, weekStart]));
    setLoadedRows((current) => [...current, ...(rebuiltMuscleWeekRows(weekStart, (data || []) as RebuiltVolume[]) as RebuiltMuscleWeekRow[])]);
  }

  if (loadError) return <Card><p className="text-sm text-red-200">Muscle analytics could not be loaded ({loadError}). Your workout data is unchanged.</p></Card>;
  if (!rows.length && weeks.length === 1) return <Card><p className="text-lg font-semibold">No muscle data yet</p><p className="mt-2 text-sm leading-6 text-zinc-500">Complete working sets to see direct and secondary muscle credit here.</p></Card>;

  return <div className="space-y-5">
    <div className="flex items-center justify-between gap-3"><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">WEEKLY VIEW</p><select aria-label="Select training week" value={selectedWeek} onChange={(event) => void selectWeek(event.target.value)} className="h-10 max-w-[11rem] rounded-xl border border-white/10 bg-[#12161c] px-3 text-sm text-white outline-none focus:border-sky-300/60">{weeks.map((week) => <option key={week} value={week}>{week === initialWeek ? `Current · ${label(week)}` : `Week of ${label(week)}`}</option>)}</select></div>
    {loadingWeek ? <p className="text-sm text-zinc-500">Loading {label(loadingWeek)}…</p> : null}
    {weekError ? <Card><p className="text-sm text-red-200">This historical week could not be loaded ({weekError}). Your workout data is unchanged; please try again.</p></Card> : null}
    {!loadingWeek && !weekError && !weekRows.length ? <Card><p className="text-sm text-zinc-500">No completed working sets were recorded for this week.</p></Card> : null}
    {weekRows.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{summary.map((item) => <button type="button" key={item.name} onClick={() => setSelectedMuscle(item.name)} className={`min-w-0 rounded-2xl border p-3 text-left transition ${muscle === item.name ? "border-sky-300/35 bg-sky-300/[0.08]" : "border-white/[0.08] bg-white/[0.03] hover:border-white/[0.16]"}`}><p className="truncate text-xs font-bold tracking-wide text-zinc-300">{formatMuscleName(item.name).toUpperCase()}</p><p className="mt-2 text-xl font-semibold tabular-nums">{displaySets(item.direct)}</p><p className="text-xs text-zinc-500">direct sets</p><p className="mt-2 truncate text-[11px] text-zinc-400">{displaySets(item.secondary)} secondary credit</p></button>)}</div> : null}
    {muscle ? <div className="grid gap-5 lg:grid-cols-[1.15fr_.85fr]"><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">WEEKLY TREND</p><h2 className="mt-1 text-lg font-semibold">{formatMuscleName(muscle)} direct sets</h2><p className="mt-2 text-xs leading-5 text-zinc-500">Direct working sets in each week you trained. Warm-ups are excluded.</p><div className="mt-4"><ProgressChart points={historyWeeks.map((week, index) => ({ label: label(week), value: selectedHistory[index] || 0 }))} unit="sets" label={`${formatMuscleName(muscle)} weekly direct sets`} /></div></Card><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">CREDIT BREAKDOWN</p><h2 className="mt-1 text-lg font-semibold">{label(selectedWeek)}</h2><div className="mt-5 space-y-3"><Metric label="Direct credited sets" value={displaySets(selectedSummary?.direct || 0)} /><Metric label="Secondary credited sets" value={displaySets(selectedSummary?.secondary || 0)} /></div></Card></div> : null}
  </div>;
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="rounded-xl border border-white/[0.08] bg-black/20 p-3"><p className="text-[10px] font-bold tracking-wide text-zinc-500">{label.toUpperCase()}</p><p className="mt-1 truncate text-lg font-semibold tabular-nums">{value}</p></div>; }

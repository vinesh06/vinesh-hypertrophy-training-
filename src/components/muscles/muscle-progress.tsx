"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { ProgressChart } from "@/components/analytics/progress-chart";

const muscles = ["Chest", "Back", "Shoulders", "Biceps", "Triceps", "Traps", "Quads", "Hamstrings", "Glutes", "Calves", "Abs"];
type WeeklyRow = { muscle_name: string; week_start: string; direct_sets: number; logged_volume: number; sessions: number; contributing_exercises: number };
type ExerciseSession = { muscle_name: string; exercise_id: string; exercise_name: string; session_id: string; performed_at: string; direct_sets: number; logged_volume: number; top_weight: number; top_reps: number; estimated_1rm: number };

function addDays(value: string, days: number) { const date = new Date(value + "T12:00:00Z"); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); }
function weekLabel(value: string) { return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(value + "T12:00:00Z")); }
function formatVolume(value: number) { return Math.round(value).toLocaleString() + " kg"; }
function trendLabel(current: WeeklyRow | undefined, previous: WeeklyRow | undefined, allRows: WeeklyRow[]) {
  const completedSessions = allRows.reduce((total, row) => total + Number(row.sessions), 0);
  if (completedSessions < 2) return "Building baseline";
  if (!current) return "No completed sets";
  if (!previous) return "Building baseline";
  if (Number(current.logged_volume) > Number(previous.logged_volume)) return "More logged work";
  if (Number(current.logged_volume) < Number(previous.logged_volume)) return "Less logged work";
  return "Similar logged work";
}

export function MuscleProgress({ weeklyRows, exerciseSessions, initialWeek, loadError }: { weeklyRows: WeeklyRow[]; exerciseSessions: ExerciseSession[]; initialWeek: string; loadError?: string | null }) {
  const [muscle, setMuscle] = useState("Chest");
  const [week, setWeek] = useState(initialWeek);
  const weeks = useMemo(() => Array.from(new Set([initialWeek, ...weeklyRows.map((row) => row.week_start)])).sort().reverse(), [initialWeek, weeklyRows]);
  const overview = useMemo(() => muscles.map((name) => {
    const rows = weeklyRows.filter((row) => row.muscle_name === name);
    const current = rows.find((row) => row.week_start === week);
    const previous = rows.find((row) => row.week_start === addDays(week, -7));
    return { name, current, trend: trendLabel(current, previous, rows) };
  }), [week, weeklyRows]);
  const selectedRows = weeklyRows.filter((row) => row.muscle_name === muscle).sort((a, b) => a.week_start.localeCompare(b.week_start));
  const current = selectedRows.find((row) => row.week_start === week);
  const previous = selectedRows.find((row) => row.week_start === addDays(week, -7));
  const selectedSessions = exerciseSessions.filter((row) => row.muscle_name === muscle);
  const weekSessions = selectedSessions.filter((row) => row.performed_at.slice(0, 10) >= week && row.performed_at.slice(0, 10) < addDays(week, 7));
  const exerciseRows = Array.from(new Set(weekSessions.map((row) => row.exercise_id))).map((exerciseId) => {
    const rows = selectedSessions.filter((row) => row.exercise_id === exerciseId).sort((a, b) => b.performed_at.localeCompare(a.performed_at));
    const currentRows = weekSessions.filter((row) => row.exercise_id === exerciseId);
    const latest = rows[0]; const previousSession = rows[1];
    const currentSets = currentRows.reduce((total, row) => total + Number(row.direct_sets), 0);
    const performanceTrend = previousSession && Number(latest.estimated_1rm) !== Number(previousSession.estimated_1rm) ? Number(latest.estimated_1rm) > Number(previousSession.estimated_1rm) ? "↑ Estimated performance" : "↓ Estimated performance" : rows.length >= 2 ? "→ Similar estimate" : "Building baseline";
    return { ...latest, currentSets, sessions: rows.length, performanceTrend };
  }).sort((a, b) => b.currentSets - a.currentSets || a.exercise_name.localeCompare(b.exercise_name));
  const chartPoints = selectedRows.slice(-8).map((row) => ({ label: weekLabel(row.week_start), value: Number(row.logged_volume) }));
  const historyRows = [...selectedRows].sort((a, b) => b.week_start.localeCompare(a.week_start)).slice(0, 6);

  if (loadError) return <Card><p className="text-sm text-red-200">Muscle analytics could not be loaded ({loadError}). Your workout data is unchanged.</p></Card>;
  return <div className="space-y-5"><div className="flex items-center justify-between gap-3"><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">WEEKLY VIEW</p><select aria-label="Select week" value={week} onChange={(event) => setWeek(event.target.value)} className="h-10 max-w-[11rem] rounded-xl border border-white/10 bg-[#12161c] px-3 text-sm text-white outline-none focus:border-lime-300/60">{weeks.map((value) => <option value={value} key={value}>{value === initialWeek ? `Current · ${weekLabel(value)}` : `Week of ${weekLabel(value)}`}</option>)}</select></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{overview.map((item) => <button type="button" key={item.name} onClick={() => setMuscle(item.name)} className={`min-w-0 rounded-2xl border p-3 text-left transition ${muscle === item.name ? "border-lime-300/35 bg-lime-300/[0.08]" : "border-white/[0.08] bg-white/[0.03] hover:border-white/[0.16]"}`}><p className="truncate text-xs font-bold tracking-wide text-zinc-300">{item.name.toUpperCase()}</p><p className="mt-2 text-xl font-semibold tabular-nums">{item.current ? Number(item.current.direct_sets) : 0}</p><p className="text-xs text-zinc-500">direct sets</p><p className="mt-2 truncate text-[11px] text-zinc-400">{item.trend}</p></button>)}</div><Card className="border-lime-300/15 bg-gradient-to-br from-lime-300/[0.06] to-white/[0.025]"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold tracking-[0.15em] text-lime-200">MUSCLE DETAIL</p><h2 className="mt-1 text-2xl font-semibold tracking-tight">{muscle}</h2><p className="mt-2 text-sm text-zinc-400">Direct primary-muscle work from completed workouts only.</p></div><p className="rounded-full border border-white/[0.09] px-3 py-1 text-xs text-zinc-400">{trendLabel(current, previous, selectedRows)}</p></div><div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4"><Metric label="Direct sets" value={String(current ? Number(current.direct_sets) : 0)} /><Metric label="Logged training volume" value={current ? formatVolume(Number(current.logged_volume)) : "—"} /><Metric label="Completed sessions" value={String(current ? Number(current.sessions) : 0)} /><Metric label="Exercises" value={String(current ? Number(current.contributing_exercises) : 0)} /></div></Card>{!selectedRows.length ? <Card><p className="text-lg font-semibold">No muscle data yet</p><p className="mt-2 text-sm leading-6 text-zinc-500">Start logging completed workouts to build your {muscle.toLowerCase()} progress history.</p></Card> : <><div className="grid gap-5 lg:grid-cols-[1.15fr_.85fr]"><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">PERFORMANCE CONTEXT</p><h2 className="mt-1 text-lg font-semibold">Logged training volume</h2><p className="mt-2 text-xs leading-5 text-zinc-500">Completed primary-muscle sets only. This tracks weight × reps; it does not prove muscle growth.</p><div className="mt-4"><ProgressChart points={chartPoints} unit="kg" label={`${muscle} logged training volume trend`} /></div></Card><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">WEEKLY HISTORY</p><h2 className="mt-1 text-lg font-semibold">Recent direct work</h2><div className="mt-4 space-y-2">{historyRows.map((row) => <button type="button" key={row.week_start} onClick={() => setWeek(row.week_start)} className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm ${week === row.week_start ? "bg-lime-300/10 text-lime-100" : "bg-black/20 text-zinc-300"}`}><span>{weekLabel(row.week_start)}</span><span className="text-xs text-zinc-500">{Number(row.direct_sets)} sets · {formatVolume(Number(row.logged_volume))}</span></button>)}</div></Card></div><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">TRAINING BREAKDOWN</p><h2 className="mt-1 text-lg font-semibold">{muscle} exercises</h2><p className="mt-2 text-xs leading-5 text-zinc-500">Recent performance uses the latest completed session. Trend compares Epley estimated 1RM only when two sessions exist.</p>{exerciseRows.length ? <div className="mt-4 space-y-3">{exerciseRows.map((row) => <div key={row.exercise_id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-medium text-zinc-100">{row.exercise_name}</p><p className="mt-1 text-xs text-zinc-500">{row.currentSets} direct sets this week · {row.sessions} completed sessions</p></div><p className="shrink-0 text-xs text-zinc-400">{row.performanceTrend}</p></div><p className="mt-3 text-sm text-zinc-300">Recent: {Number(row.top_weight).toFixed(1)} kg × {row.top_reps}</p></div>)}</div> : <p className="mt-4 text-sm leading-6 text-zinc-500">No completed {muscle.toLowerCase()} sets in this selected week.</p>}</Card></>}</div>;
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="rounded-xl border border-white/[0.08] bg-black/20 p-3"><p className="text-[10px] font-bold tracking-wide text-zinc-500">{label.toUpperCase()}</p><p className="mt-1 truncate text-lg font-semibold tabular-nums">{value}</p></div>; }

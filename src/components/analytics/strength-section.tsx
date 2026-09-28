"use client";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { ProgressChart } from "./progress-chart";
import { createClient } from "@/lib/supabase/client";
const exercises = ["Incline Bench Press", "Weighted Pull-Up", "Weighted Dips", "Back Squat", "Romanian Deadlift", "Leg Press", "EZ-Bar Curl"];
type Point = { performed_at: string; estimated_1rm: number; top_weight: number; top_reps: number };
export function StrengthSection() {
  const [exercise, setExercise] = useState(exercises[0]); const [points, setPoints] = useState<Point[]>([]); const [loadedExercise, setLoadedExercise] = useState<string | null>(null); const [errorExercise, setErrorExercise] = useState<string | null>(null);
  useEffect(() => { let active = true; createClient().rpc("analytics_strength", { p_exercise_name: exercise }).then(({ data, error: rpcError }) => { if (!active) return; setLoadedExercise(exercise); setErrorExercise(rpcError ? exercise : null); if (!rpcError) setPoints((data || []) as Point[]); }); return () => { active = false; }; }, [exercise]);
  const loading = loadedExercise !== exercise; const error = errorExercise === exercise;
  const chartPoints = points.map((point) => ({ label: new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(point.performed_at)), value: Number(point.estimated_1rm) }));
  return <Card><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold tracking-wide text-zinc-500">STRENGTH TREND</p><h2 className="mt-1 text-lg font-semibold">Estimated 1RM</h2></div><select aria-label="Select exercise" value={exercise} onChange={(event) => setExercise(event.target.value)} className="h-10 max-w-full rounded-xl border border-white/10 bg-[#12161c] px-3 text-sm text-white outline-none focus:border-lime-300/60">{exercises.map((name) => <option key={name}>{name}</option>)}</select></div><p className="mt-2 text-xs leading-5 text-zinc-500">Epley estimate: logged weight × (1 + reps / 30). This is not an actual 1RM.</p><div className="mt-4">{loading ? <p className="min-h-40 pt-12 text-center text-sm text-zinc-500">Loading strength data…</p> : error ? <p className="min-h-40 pt-12 text-center text-sm text-red-300">Strength data is unavailable right now.</p> : <ProgressChart points={chartPoints} label="Estimated one repetition maximum trend" />}</div></Card>;
}

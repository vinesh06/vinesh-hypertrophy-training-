"use client";

import { useState } from "react";
import { Card } from "@/components/ui/card";
import { shortDate } from "@/lib/training-calendar";
import { ProgressChart } from "./progress-chart";

export type ExerciseTrend = {
  exerciseId: string;
  name: string;
  unit: "external_load_kg" | "assistance_kg" | "bodyweight";
  points: { date: string; value: number }[];
};

const metrics = {
  external_load_kg: { title: "Estimated 1RM", unit: "kg", note: "Epley estimate from your best set: weight × (1 + reps / 30). This is not an actual 1RM." },
  assistance_kg: { title: "Machine assistance", unit: "kg", note: "Lowest assistance used each session. Lower is stronger." },
  bodyweight: { title: "Best set", unit: "reps", note: "Most reps in a single bodyweight set each session." },
};

export function ExerciseTrendCard({ trends }: { trends: ExerciseTrend[] }) {
  const [selectedId, setSelectedId] = useState(trends[0]?.exerciseId);
  const trend = trends.find((item) => item.exerciseId === selectedId) || trends[0];
  const metric = metrics[trend?.unit || "external_load_kg"];
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-zinc-500">STRENGTH TREND</p>
          <h2 className="mt-1 text-lg font-semibold">{metric.title}</h2>
        </div>
        {trend ? (
          <select aria-label="Select exercise" value={trend.exerciseId} onChange={(event) => setSelectedId(event.target.value)} className="h-10 max-w-full rounded-xl border border-white/10 bg-[#12161c] px-3 text-sm text-white outline-none focus:border-lime-300/60">
            {trends.map((item) => <option key={item.exerciseId} value={item.exerciseId}>{item.name}</option>)}
          </select>
        ) : null}
      </div>
      <p className="mt-2 text-xs leading-5 text-zinc-500">{metric.note}</p>
      <div className="mt-4">
        <ProgressChart points={(trend?.points || []).map((point) => ({ label: shortDate(point.date), value: point.value }))} unit={metric.unit} label={`${trend?.name || "Exercise"} trend`} />
      </div>
    </Card>
  );
}

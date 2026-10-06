"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export type MissedWorkoutOption = {
  id: string;
  name: string;
  scheduledLabel: string;
  inProgress: boolean;
};

export function MissedWorkoutPicker({
  workouts,
}: {
  workouts: MissedWorkoutOption[];
}) {
  const [open, setOpen] = useState(false);
  if (!workouts.length) return null;

  return (
    <Card className="border-sky-300/15 bg-sky-300/[0.04]">
      <p className="text-xs font-bold tracking-[0.14em] text-sky-100">
        {open ? "MISSED WORKOUTS" : "MISSED A WORKOUT?"}
      </p>
      <p className="mt-2 text-sm leading-6 text-zinc-400">
        Your programme stays on its normal calendar. Choose one to train today
        without moving or changing the scheduled workout.
      </p>
      <Button
        variant="secondary"
        className="mt-4"
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Hide missed workouts" : "Train missed workout"}
      </Button>
      {open ? (
        <div className="mt-4 space-y-2">
          {workouts.map((workout) => (
            <Link
              key={workout.id}
              href={`/app/workout?reschedule=${encodeURIComponent(workout.id)}`}
              className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-black/15 px-3 py-2.5 transition hover:border-lime-300/25"
            >
              <span>
                <span className="block text-sm font-medium text-white">
                  {workout.name}
                </span>
                <span className="mt-0.5 block text-xs text-zinc-500">
                  {workout.scheduledLabel} ·{" "}
                  {workout.inProgress ? "In progress" : "Missed"}
                </span>
              </span>
              <span className="max-w-[45%] text-right text-xs font-semibold leading-4 text-lime-200">
                {workout.inProgress ? "Resume →" : `Train ${workout.name} →`}
              </span>
            </Link>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

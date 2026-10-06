"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type Timer = { label: string; seconds: number };

export function RestTimer({
  timer,
  onClear,
}: {
  timer: Timer;
  onClear: () => void;
}) {
  const [remaining, setRemaining] = useState(timer.seconds);
  const [running, setRunning] = useState(true);

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(
      () => setRemaining((value) => (value > 0 ? value - 1 : 0)),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [running]);

  const minutes = Math.floor(remaining / 60);
  const seconds = String(remaining % 60).padStart(2, "0");
  const finished = remaining === 0;

  return (
    <aside
      aria-label="Rest timer"
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-40 mx-auto max-w-md rounded-2xl border border-lime-300/20 bg-[#161b17]/95 p-4 shadow-2xl shadow-black/40 backdrop-blur lg:bottom-5"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-bold tracking-[0.15em] text-lime-300">
            {finished ? "REST COMPLETE" : "REST TIMER"}
          </p>
          <p className="mt-1 truncate text-sm text-zinc-300">{timer.label}</p>
        </div>
        <p
          aria-live="polite"
          className="shrink-0 font-mono text-3xl font-semibold tabular-nums tracking-tight text-white"
        >
          {minutes}:{seconds}
        </p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          className="text-xs"
          onClick={() => (finished ? onClear() : setRunning((value) => !value))}
        >
          {finished ? "Continue" : running ? "Pause" : "Resume"}
        </Button>
        <Button
          variant="secondary"
          className="text-xs"
          disabled={finished}
          onClick={() => setRemaining((value) => Math.max(0, value - 15))}
        >
          −15 sec
        </Button>
        <Button
          className="text-xs"
          disabled={finished}
          onClick={() => setRemaining((value) => value + 15)}
        >
          +15 sec
        </Button>
        <Button variant="ghost" className="text-xs" onClick={onClear}>
          {finished ? "Close" : "Skip rest"}
        </Button>
      </div>
    </aside>
  );
}

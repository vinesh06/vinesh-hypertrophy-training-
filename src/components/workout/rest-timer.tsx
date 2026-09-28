"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type Timer = { label: string; seconds: number };
export function RestTimer({ timer, onClear }: { timer: Timer; onClear: () => void }) {
  const [remaining, setRemaining] = useState(timer.seconds);
  const [running, setRunning] = useState(true);
  useEffect(() => {
    if (!running || remaining <= 0) return;
    const interval = window.setInterval(() => setRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(interval);
  }, [running, remaining]);
  const minutes = Math.floor(remaining / 60); const seconds = String(remaining % 60).padStart(2, "0");
  const finished = remaining === 0;
  return <aside className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-40 mx-auto max-w-md rounded-2xl border border-lime-300/20 bg-[#161b17]/95 p-3 shadow-2xl shadow-black/40 backdrop-blur lg:bottom-5"><div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold tracking-[0.15em] text-lime-300">{finished ? "REST COMPLETE" : "REST TIMER"}</p><p className="mt-0.5 text-sm text-zinc-300">{timer.label}</p></div><p className="font-mono text-2xl font-semibold tabular-nums text-white">{minutes}:{seconds}</p></div><div className="mt-3 grid grid-cols-4 gap-2"><Button variant="secondary" className="px-2 text-xs" onClick={() => setRunning(!running)}>{finished ? "Done" : running ? "Pause" : "Resume"}</Button><Button variant="secondary" className="px-2 text-xs" onClick={() => setRemaining((value) => value + 15)}>+15s</Button><Button variant="secondary" className="px-2 text-xs" onClick={() => setRemaining((value) => value + 30)}>+30s</Button><Button variant="ghost" className="px-2 text-xs" onClick={onClear}>{finished ? "Close" : "Skip"}</Button></div></aside>;
}

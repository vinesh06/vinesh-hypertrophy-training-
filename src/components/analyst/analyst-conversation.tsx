"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TrainingAnalystResponse } from "@/components/app/training-analyst-card";

type Props = { sessionId?: string; exerciseId?: string; availableEquipment: string[]; available: boolean };

export function AnalystConversation({ sessionId, exerciseId, availableEquipment, available }: Props) {
  const [question, setQuestion] = useState("");
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  async function ask() {
    setLoading(true); setError(null);
    try {
      const response = await fetch("/api/training-analyst", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, ...(sessionId ? { sessionId } : {}), ...(exerciseId ? { exerciseId } : {}), ...(availableEquipment.length ? { availableEquipment } : {}) }) });
      const payload = await response.json() as { analysis?: string; error?: string };
      if (!response.ok || !payload.analysis) throw new Error(payload.error || "Analysis is unavailable.");
      setAnalysis(payload.analysis);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Analysis is temporarily unavailable."); }
    finally { setLoading(false); }
  }
  return <Card>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">AI TRAINING ANALYST</p><h2 className="mt-1 text-lg font-semibold">Ask about the next session</h2></div><span className="rounded-full border border-white/[0.08] px-2.5 py-1 text-[10px] font-bold tracking-wide text-zinc-400">READ ONLY</span></div>
    {available ? <><p className="mt-3 text-sm leading-6 text-zinc-400">The analyst receives a bounded, exercise-specific evidence summary. It cannot change your programme, sets, or preferences.</p><label className="mt-4 block text-xs font-semibold text-zinc-400" htmlFor="analyst-question">Question (optional)</label><textarea id="analyst-question" maxLength={1000} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="What should I focus on in my next session?" className="mt-2 min-h-24 w-full rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-white outline-none focus:border-lime-300/60" /><Button onClick={ask} loading={loading} className="mt-3">Review my training</Button>{analysis ? <TrainingAnalystResponse analysis={analysis} /> : null}{error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}</> : <p className="mt-3 text-sm text-zinc-500">The AI analyst is not configured. Your deterministic targets above remain available.</p>}
  </Card>;
}

"use client";

import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export function TrainingAnalystCard({ available }: { available: boolean }) {
  const [analysis, setAnalysis] = useState<string | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  async function generate() { setLoading(true); setError(null); try { const response = await fetch("/api/training-analyst", { method: "POST" }); const payload = await response.json() as { analysis?: string; error?: string }; if (!response.ok || !payload.analysis) throw new Error(payload.error); setAnalysis(payload.analysis); } catch { setError("Analysis is temporarily unavailable. Your training data has not changed."); } finally { setLoading(false); } }
  return <Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">TRAINING ANALYST</p><h2 className="mt-1 text-lg font-semibold">Evidence first</h2>{available ? <><p className="mt-3 text-sm leading-6 text-zinc-400">Generate a concise review from your own program, completed sessions, volume, bodyweight, and records.</p><Button onClick={generate} loading={loading} className="mt-4">Review my training</Button>{analysis ? <div className="mt-4 whitespace-pre-wrap rounded-xl border border-white/[0.08] bg-black/20 p-3 text-sm leading-6 text-zinc-300">{analysis}</div> : null}{error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}</> : <p className="mt-3 text-sm leading-6 text-zinc-500">Not configured. The app continues to provide data-backed progression, volume, PR, and consistency insights without generating invented analysis.</p>}</Card>;
}

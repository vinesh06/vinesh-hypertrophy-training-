"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

type ReviewSection = { title: string; body: string };
const sectionOrder = ["Overall", "Performance", "Bodyweight", "Focus", "Coach Take"];

function cleanTitle(value: string) {
  return value.replace(/^#+\s*/, "").replace(/^[^A-Za-z]*\s*/, "").trim();
}

function parseReview(markdown: string): ReviewSection[] {
  const sections: ReviewSection[] = [];
  let current: ReviewSection | null = null;
  markdown.split("\n").forEach((line) => {
    if (/^#{1,3}\s+/.test(line)) {
      const title = cleanTitle(line);
      if (sectionOrder.includes(title)) { current = { title, body: "" }; sections.push(current); return; }
    }
    if (current) current.body += `${current.body ? "\n" : ""}${line}`;
  });
  if (!sections.length) return [{ title: "Training Review", body: markdown }];
  return sections.filter((section) => section.body.trim());
}

function sectionTone(title: string) {
  if (title === "Performance") return "border-lime-300/20 bg-lime-300/[0.05]";
  if (title === "Focus") return "border-sky-300/15 bg-sky-300/[0.04]";
  return "border-white/[0.08] bg-black/20";
}

export function TrainingAnalystResponse({ analysis }: { analysis: string }) {
  const sections = parseReview(analysis);
  return <div className="mt-5 grid gap-3 sm:grid-cols-2">{sections.map((section) => <section key={section.title} className={`rounded-xl border p-4 ${sectionTone(section.title)} ${section.title === "Coach Take" || section.title === "Overall" ? "sm:col-span-2" : ""}`}><p className="text-xs font-bold tracking-[0.12em] text-zinc-300">{section.title.toUpperCase()}</p><div className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-300">{section.body.trim()}</div></section>)}</div>;
}

export function TrainingAnalystCard({ available }: { available: boolean }) {
  const [analysis, setAnalysis] = useState<string | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const hasAnalysis = useMemo(() => Boolean(analysis), [analysis]);
  async function generate() { setLoading(true); setError(null); try { const response = await fetch("/api/training-analyst", { method: "POST" }); const payload = await response.json() as { analysis?: string; error?: string }; if (!response.ok || !payload.analysis) throw new Error(payload.error); setAnalysis(payload.analysis); } catch { setError("Analysis is temporarily unavailable. Your training data has not changed."); } finally { setLoading(false); } }
  return <Card><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">TRAINING ANALYST</p><h2 className="mt-1 text-lg font-semibold">Training Review</h2></div><span className="rounded-full border border-white/[0.08] px-2.5 py-1 text-[10px] font-bold tracking-wide text-zinc-400">GROUNDED REVIEW</span></div>{available ? <><p className="mt-3 text-sm leading-6 text-zinc-400">A concise interpretation of your logged training, performance, bodyweight, and records.</p><Button onClick={generate} loading={loading} className="mt-4">Review my training</Button>{hasAnalysis && analysis ? <TrainingAnalystResponse analysis={analysis} /> : null}{error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}</> : <p className="mt-3 text-sm leading-6 text-zinc-500">Not configured. The app continues to provide data-backed progression, volume, PR, and consistency insights without generating invented analysis.</p>}</Card>;
}

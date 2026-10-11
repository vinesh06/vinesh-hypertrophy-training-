import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { canUseTrainingAnalyst } from "@/lib/training-analyst";
import { loadAnalystEvidence } from "@/lib/training-analyst-context";
import { validateAnalystRequest } from "@/lib/training-coach.mjs";
import { requestGroqTrainingAnalysis, createAnalystRateLimiter } from "@/lib/training-analyst-provider.mjs";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";

const limiter = createAnalystRateLimiter();
const maxBodyCharacters = 4_096;

async function inputFrom(request: Request) {
  const text = await request.text();
  if (!text) return validateAnalystRequest({});
  if (text.length > maxBodyCharacters) throw new Error("Analyst request is too large.");
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error("Invalid analyst request."); }
  return validateAnalystRequest(parsed);
}

export async function POST(request: Request) {
  const apiKey = process.env.GROQ_API_KEY;
  const model = process.env.GROQ_MODEL;
  if (!canUseTrainingAnalyst() || !apiKey || !model) return NextResponse.json({ error: "Training Analyst is not configured." }, { status: 503 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: "Invalid analyst request origin." }, { status: 403 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!limiter.allow(user.id)) return NextResponse.json({ error: "Too many analyst requests. Please wait a few minutes." }, { status: 429 });
  try {
    const input = await inputFrom(request);
    const evidence = await loadAnalystEvidence(supabase, user.id, isRebuiltTrainingRolloutEnabled(), await userTrainingTimeZone(), input);
    const analysis = await requestGroqTrainingAnalysis({ apiKey, model, evidence, question: input.question, signal: AbortSignal.timeout(25_000) });
    return NextResponse.json({ analysis });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Training Analyst is temporarily unavailable.";
    const clientError = /^(Invalid|List up to|Keep the|Analyst request|Rebuilt workout|This active workout|This exercise)/.test(message);
    return NextResponse.json({ error: clientError ? message : "Training Analyst is temporarily unavailable. Your training data has not changed." }, { status: clientError ? 400 : 502 });
  }
}

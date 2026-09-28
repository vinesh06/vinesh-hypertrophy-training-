import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { analystInstructions, type TrainingAnalystContext } from "@/lib/training-analyst";

export async function POST() {
  const apiKey = process.env.GROQ_API_KEY;
  const model = process.env.GROQ_MODEL;
  if (!apiKey || !model) return NextResponse.json({ error: "Training Analyst is not configured." }, { status: 503 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const now = new Date(); const weekStart = new Date(now); weekStart.setHours(0, 0, 0, 0); weekStart.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const [{ data: program }, { count: completedWorkoutsThisWeek }, { data: volume }, { data: weights }, { data: records }] = await Promise.all([
    supabase.from("programs").select("name, duration_weeks, created_at").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("workout_sessions").select("id", { count: "exact", head: true }).not("completed_at", "is", null).gte("completed_at", weekStart.toISOString()),
    supabase.rpc("analytics_weekly_volume"),
    supabase.from("bodyweight_logs").select("weight").order("recorded_at", { ascending: false }).limit(2),
    supabase.rpc("analytics_personal_records"),
  ]);
  const currentWeek = program ? Math.max(1, Math.min(program.duration_weeks, Math.floor((Date.now() - new Date(program.created_at).getTime()) / 604800000) + 1)) : 0;
  const latestVolume = Array.isArray(volume) && volume.length ? Number(volume.at(-1)?.total_volume) : null;
  const context: TrainingAnalystContext = {
    program: program ? { name: program.name, week: currentWeek } : null,
    completedWorkoutsThisWeek: completedWorkoutsThisWeek || 0,
    recentVolume: Number.isFinite(latestVolume) ? latestVolume : null,
    bodyweight: weights?.[0] ? { current: Number(weights[0].weight), previous: weights[1] ? Number(weights[1].weight) : null } : null,
    progression: [],
    records: ((records || []) as { exercise_name: string; estimated_1rm: number }[]).slice(0, 6).map((record) => ({ exercise: record.exercise_name, estimated1rm: Number(record.estimated_1rm) })),
  };
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ model, temperature: 0.2, max_completion_tokens: 420, messages: [{ role: "system", content: analystInstructions }, { role: "user", content: `Analyze this JSON training context only:\n${JSON.stringify(context)}` }] }) });
    if (!response.ok) return NextResponse.json({ error: "Training Analyst is temporarily unavailable." }, { status: 502 });
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const analysis = payload.choices?.[0]?.message?.content?.trim();
    if (!analysis) return NextResponse.json({ error: "Training Analyst returned no analysis." }, { status: 502 });
    return NextResponse.json({ analysis });
  } catch { return NextResponse.json({ error: "Training Analyst is temporarily unavailable." }, { status: 502 }); }
}

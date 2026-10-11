export const analystInstructions = `You are a professional hypertrophy coach. Use only supplied facts. Write a concise premium coaching review with these Markdown headings: Overall, Performance, Bodyweight, Focus, Coach Take. Never mention databases, JSON, APIs, arrays, payloads, or internal metrics. Do not invent weights, reps, PRs, trends, injuries, fatigue, recovery, nutrition, sleep, body composition, or medical claims. With only 1-2 workouts, describe the result as a baseline and avoid trend claims. Mention only meaningful compound performance, genuine records, or estimated 1RM as an estimate. If logged volume is useful, label it kg of logged training volume. Give 2-4 factual focus bullets. Never claim that an exercise was substituted unless it appears in the actual-exercise history. Never treat warm-up sets as progression, PR, or volume evidence. Direct and secondary muscle credit are distinct estimates, not interchangeable set totals.`;

const maxEvidenceCharacters = 48_000;
const forbiddenClaims = /\b(injury|injured|medical|diagnos(?:e|is)|pain|sleep|hormone|nutrition|body fat)\b/i;

function compactSet(set) {
  return {
    kind: set.set_kind,
    number: set.set_number,
    loadKg: set.load_kg,
    assistanceKg: set.assistance_kg,
    reps: set.reps,
    rir: set.rir_actual,
  };
}

/**
 * Removes identifiers and UI-only fields before any data leaves the app. The
 * provider receives a bounded coaching evidence summary, never database rows,
 * profile data, session tokens, or a user identifier.
 */
export function minimizeAnalystEvidence(evidence) {
  return {
    source: evidence.source,
    program: evidence.program ? { name: evidence.program.name } : null,
    week: { completed: evidence.week.completed, planned: evidence.week.planned, from: evidence.week.from, to: evidence.week.to },
    bodyweight: evidence.bodyweight ? { currentKg: evidence.bodyweight.current, previousKg: evidence.bodyweight.previous } : null,
    targets: evidence.targets.slice(0, 16).map((target) => ({
      exercise: target.exerciseName,
      prescription: { sets: target.targets.length, rirTarget: target.rirTarget, loggingUnit: target.loggingUnit },
      decision: target.decision,
      evidence: target.evidence,
      uncertainty: target.uncertainty,
      nextTargets: target.targets.slice(0, 12),
    })),
    muscleContribution: evidence.muscles.slice(0, 40).map((muscle) => ({ muscle: muscle.muscle, directSets: muscle.directSets, secondaryCredit: muscle.secondaryCredit })),
    recentActualExerciseHistory: evidence.actualHistory.slice(0, 8).map((session) => ({
      completedAt: session.completedAt,
      exercises: session.exercises.slice(0, 24).map((exercise) => ({ name: exercise.name, workingSets: exercise.workingSets.slice(0, 36).map(compactSet) })),
    })),
    limitations: evidence.limitations.slice(0, 8),
  };
}

export function buildAnalystProviderRequest(evidence, question = "") {
  const minimized = minimizeAnalystEvidence(evidence);
  const serialized = JSON.stringify(minimized);
  if (serialized.length > maxEvidenceCharacters) throw new Error("The selected training evidence is too large to analyze safely.");
  return {
    messages: [
      { role: "system", content: `${analystInstructions}\n\nUse the supplied evidence only. Deterministic targets and decisions are authoritative: explain them, do not override them. Do not infer unlogged sets, loads, exercise substitutions, medical conditions, fatigue, recovery, or equipment. State uncertainty where evidence is limited. Do not give instructions that write, save, alter, or delete training data.` },
      { role: "user", content: `Athlete question: ${question || "Give a concise read-only coaching review for the next session."}\n\nVerified coaching evidence:\n${serialized}` },
    ],
  };
}

export function validateAnalystOutput(value) {
  if (typeof value !== "string") throw new Error("The analyst returned an invalid response.");
  const analysis = value.trim();
  if (!analysis || analysis.length > 12_000 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(analysis)) throw new Error("The analyst returned an invalid response.");
  if (forbiddenClaims.test(analysis)) throw new Error("The analyst response included an unsupported claim.");
  return analysis;
}

export async function requestGroqTrainingAnalysis({ apiKey, model, evidence, question, fetchImpl = fetch, signal }) {
  const request = buildAnalystProviderRequest(evidence, question);
  let response;
  try {
    response = await fetchImpl("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, temperature: 0.2, max_completion_tokens: 700, messages: request.messages }),
      signal,
    });
  } catch {
    throw new Error("The Training Analyst is temporarily unavailable.");
  }
  if (!response.ok) throw new Error("The Training Analyst is temporarily unavailable.");
  let payload;
  try { payload = await response.json(); } catch { throw new Error("The Training Analyst returned an invalid response."); }
  return validateAnalystOutput(payload?.choices?.[0]?.message?.content);
}

/** Best-effort per-instance limit; no user data is persisted for this limit. */
export function createAnalystRateLimiter({ windowMs = 5 * 60_000, maxRequests = 5, now = () => Date.now() } = {}) {
  const requests = new Map();
  return {
    allow(key) {
      const cutoff = now() - windowMs;
      const active = (requests.get(key) || []).filter((time) => time > cutoff);
      if (active.length >= maxRequests) return false;
      active.push(now()); requests.set(key, active); return true;
    },
  };
}

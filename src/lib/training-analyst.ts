/**
 * Server-side contract for a future AI provider. Only verified, user-scoped
 * aggregates belong here; a model must never receive database credentials or
 * unrestricted query access.
 */
export type TrainingAnalystContext = {
  program: { name: string; week: number } | null;
  completedWorkoutsThisWeek: number;
  recentVolume: number | null;
  bodyweight: { current: number; previous: number | null } | null;
  progression: Array<{ exercise: string; state: string; evidence: string }>;
  records: Array<{ exercise: string; estimated1rm: number }>;
};

export const analystInstructions = `You are a professional hypertrophy coach. Use only supplied facts. Write a concise premium coaching review with these Markdown headings: Overall, Performance, Bodyweight, Focus, Coach Take. Never mention databases, JSON, APIs, arrays, payloads, or internal metrics. Do not invent weights, reps, PRs, trends, injuries, fatigue, recovery, nutrition, sleep, body composition, or medical claims. With only 1-2 workouts, describe the result as a baseline and avoid trend claims. Mention only meaningful compound performance, genuine records, or estimated 1RM as an estimate. If logged volume is useful, label it kg of logged training volume. Give 2-4 factual focus bullets.`;

export function canUseTrainingAnalyst() {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_MODEL);
}

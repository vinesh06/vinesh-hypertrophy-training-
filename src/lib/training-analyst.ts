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

export const analystInstructions = `Use only the supplied structured context. State evidence-backed observations, never invent history or measurements, and do not provide medical, injury, fatigue, body-composition, or hormone claims. Structure the response as: What changed; What is progressing; What needs attention; Suggested training focus.`;

export function canUseTrainingAnalyst() {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_MODEL);
}

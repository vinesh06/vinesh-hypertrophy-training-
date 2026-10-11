import { analystInstructions } from "./training-analyst-provider.mjs";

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

export { analystInstructions };

export function canUseTrainingAnalyst() {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_MODEL);
}

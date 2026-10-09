import "server-only";

/**
 * The rebuilt training experience needs two explicit server-side approvals.
 * This keeps rollout fail-closed when a legacy feature flag is inherited.
 */
export function isRebuiltTrainingRolloutEnabled() {
  return (
    process.env.ENABLE_REBUILT_TRAINING === "true" &&
    process.env.ENABLE_REBUILT_TRAINING_ROLLOUT === "true"
  );
}

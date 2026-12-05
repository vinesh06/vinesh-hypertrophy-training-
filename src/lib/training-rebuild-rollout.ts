import "server-only";
import { hasExplicitRebuiltTrainingRollout } from "./training-rebuild-rollout-logic.mjs";

/**
 * The rebuilt training experience needs two explicit server-side approvals.
 * This keeps rollout fail-closed when a legacy feature flag is inherited.
 */
export function isRebuiltTrainingRolloutEnabled() {
  return hasExplicitRebuiltTrainingRollout(
    process.env.ENABLE_REBUILT_TRAINING,
    process.env.ENABLE_REBUILT_TRAINING_ROLLOUT,
  );
}

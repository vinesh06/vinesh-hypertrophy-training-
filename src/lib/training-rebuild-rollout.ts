import "server-only";
import { hasExplicitRebuiltTrainingRollout, hasExplicitV3Rollout } from "./training-rebuild-rollout-logic.mjs";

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

/**
 * V3 (the 12-week physique programme) has its own rollout flag so it can be
 * enabled, or rolled back, independently of the existing V2 rollout gate.
 */
export function isV3RolloutEnabled() {
  return hasExplicitV3Rollout(
    process.env.ENABLE_REBUILT_TRAINING,
    process.env.ENABLE_V3_TRAINING_ROLLOUT,
  );
}

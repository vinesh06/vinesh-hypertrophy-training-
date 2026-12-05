/**
 * Both server-side approvals are required before any rebuilt route can replace
 * its legacy counterpart. Keeping this pure makes the fail-closed rule
 * regression-testable without exposing environment variables to the client.
 */
export function hasExplicitRebuiltTrainingRollout(trainingFlag, rolloutFlag) {
  return trainingFlag === "true" && rolloutFlag === "true";
}

/**
 * V3 (the 12-week physique programme) gets its own explicit approval, kept
 * separate from the V2 rollout flag so a future V2 rollback and a V3 rollout
 * are never coupled to the same switch. V3 still requires the base rebuilt
 * flag — it is additive to, not a replacement for, the fail-closed rule above.
 */
export function hasExplicitV3Rollout(trainingFlag, v3RolloutFlag) {
  return trainingFlag === "true" && v3RolloutFlag === "true";
}

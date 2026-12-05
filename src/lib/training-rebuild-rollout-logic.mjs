/**
 * Both server-side approvals are required before any rebuilt route can replace
 * its legacy counterpart. Keeping this pure makes the fail-closed rule
 * regression-testable without exposing environment variables to the client.
 */
export function hasExplicitRebuiltTrainingRollout(trainingFlag, rolloutFlag) {
  return trainingFlag === "true" && rolloutFlag === "true";
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const proposal = readFileSync(resolve(process.cwd(), "supabase/proposals/0014_vinesh_hypertrophy_v2_forward.sql"), "utf8");
const historicalProposal = readFileSync(resolve(process.cwd(), "supabase/proposals/0012_historical_training_sessions.sql"), "utf8");
const postgresBootstrap = readFileSync(resolve(process.cwd(), "scripts/postgres-validation-bootstrap.sql"), "utf8");

const allowedKeys = new Set(["setNumber", "repMin", "repMax", "rirMin", "rirMax", "restMinSeconds", "restMaxSeconds", "technicalFailure", "loadInstruction", "techniqueInstruction"]);
function isNullableString(value) { return value === null || typeof value === "string"; }
function validWorkingSetPrescriptions(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) return false;
  return value.every((item, index) => {
    if (!item || typeof item !== "object" || Object.keys(item).some((key) => !allowedKeys.has(key)) || item.setNumber !== index + 1 || typeof item.technicalFailure !== "boolean" || !isNullableString(item.loadInstruction) || !isNullableString(item.techniqueInstruction)) return false;
    const validRest = (item.restMinSeconds === null && item.restMaxSeconds === null) || (Number.isInteger(item.restMinSeconds) && Number.isInteger(item.restMaxSeconds) && item.restMinSeconds >= 30 && item.restMaxSeconds >= item.restMinSeconds && item.restMaxSeconds <= 900);
    if (!validRest) return false;
    if (item.technicalFailure) return item.repMin === null && item.repMax === null && item.rirMin === null && item.rirMax === null;
    return Number.isInteger(item.repMin) && Number.isInteger(item.repMax) && item.repMin >= 1 && item.repMax >= item.repMin && item.repMax <= 100 && Number.isFinite(item.rirMin) && Number.isFinite(item.rirMax) && item.rirMin >= 0 && item.rirMax >= item.rirMin && item.rirMax <= 10;
  });
}

assert.match(proposal, /APPLIED FORWARD MIGRATION — DO NOT REPLAY/);
assert.match(proposal, /'Upper A'.*'Lower A'.*'Upper B'.*'Lower B'.*'Specialization'/s);
assert.doesNotMatch(proposal, /\b(?:delete\s+from|truncate\s+table|drop\s+table)\b/i);
assert.doesNotMatch(proposal, /superset/i, "V2 must not invent a superset");

const requiredLabels = [
  "Low-Incline Dumbbell Press — 15–30°",
  "Neutral-Grip Lat Pulldown",
  "Chest-Supported Cable or Machine Row — elbows flared approximately 45°",
  "Behind-the-Back Cable Lateral Raises",
  "Incline Bayesian Cable Curls",
  "Single-Arm Overhead Cable Triceps Extensions",
  "Heels-Elevated Smith Machine Squats",
  "Barbell or Dumbbell Romanian Deadlifts",
  "Leg Extensions",
  "Seated Calf Raises",
  "Kneeling Cable Rope Crunches",
  "High-Incline Dumbbell Press",
  "Wide-Grip Lat Pulldown",
  "Flat Dumbbell Press",
  "Reverse Pec Deck",
  "Incline Dumbbell Hammer Curls",
  "Cable Rope Triceps Pushdowns",
  "Dumbbell or Barbell Romanian Deadlifts",
  "Dumbbell Walking Lunges",
  "Lying Leg Curls",
  "Standing Single-Leg Calf Raises",
  "Hanging Leg Raises",
  "Low-Incline Cable Chest Flyes",
  "Lean-Away Cable Lateral Raises",
  "Face Pulls",
  "EZ-Bar Preacher Curls",
  "Cross-Cable Overhead Triceps Extensions",
  "Seated Wrist Curls",
  "Reverse Wrist Curls",
];

for (const label of requiredLabels) {
  assert.ok(proposal.includes(label), `Missing V2 prescription: ${label}`);
}
assert.equal(requiredLabels.length, 29, "The authoritative programme has 29 original exercise entries");

for (const instruction of [
  "3–5 bottom-half lengthened partials",
  "rest 15 seconds, then 2–4 additional reps to failure",
  "reduce by another 25% and continue to final failure",
  "5 bottom-half partials",
  "five-second isometric hold at the top",
  "4 overhead stretch partials",
]) {
  assert.ok(proposal.includes(instruction), `Missing intensity instruction: ${instruction}`);
}

assert.match(proposal, /'seated-wrist-curl'.*2,12,20/s);
assert.match(proposal, /'reverse-wrist-curl'.*2,15,25/s);
assert.match(proposal, /install_vinesh_hypertrophy_v2_program/);
assert.match(proposal, /An active rebuilt training programme already exists/);
assert.match(proposal, /An inactive V2 programme already exists/);
assert.match(proposal, /original_working_set_prescriptions/);
assert.match(proposal, /valid_v2_working_set_prescriptions/);
assert.match(proposal, /normalise_v2_working_set_prescriptions/);
assert.match(proposal, /'techniqueInstruction', item -> 'techniqueInstruction'\s*\)\s*end\s+order by ordinal/s, "V2 prescription normalizer must close its CASE expression before aggregate ordering");
assert.match(postgresBootstrap, /create schema if not exists extensions;\s*create extension if not exists pgcrypto with schema extensions;/s, "The disposable PostgreSQL bootstrap must provide extensions.digest");
assert.match(historicalProposal, /extensions\.digest\(/, "The historical-session proposal requires the established extensions.digest convention");
assert.match(proposal, /extensions\.digest\(/, "The V2 historical-session replacement must retain the established extensions.digest convention");
assert.match(proposal, /create or replace function public\.record_completed_training_session\(/);
assert.match(proposal, /v_option\.prescription_label,\s*v_option\.execution_cue,\s*v_option\.working_set_prescriptions/s);
assert.match(proposal, /'technicalFailure', true/);
assert.match(proposal, /'restMinSeconds', null/);
assert.match(proposal, /'restMaxSeconds', null/);

const validFixedSet = [{ setNumber: 1, repMin: 8, repMax: 10, rirMin: 0, rirMax: 1, restMinSeconds: 120, restMaxSeconds: 120, technicalFailure: false, loadInstruction: null, techniqueInstruction: null }];
const validUnspecifiedRest = [{ setNumber: 1, repMin: 12, repMax: 12, rirMin: 0, rirMax: 0, restMinSeconds: null, restMaxSeconds: null, technicalFailure: false, loadInstruction: null, techniqueInstruction: "To failure." }];
const validTechnicalFailure = [{ setNumber: 1, repMin: null, repMax: null, rirMin: null, rirMax: null, restMinSeconds: null, restMaxSeconds: null, technicalFailure: true, loadInstruction: null, techniqueInstruction: "Maximum clean reps until technical failure." }];
assert.ok(validWorkingSetPrescriptions(validFixedSet));
assert.ok(validWorkingSetPrescriptions(validUnspecifiedRest));
assert.ok(validWorkingSetPrescriptions(validTechnicalFailure));
assert.equal(validWorkingSetPrescriptions([{ ...validFixedSet[0], rirMin: 2, rirMax: 1 }]), false, "RIR ranges must be ordered");
assert.equal(validWorkingSetPrescriptions([{ ...validFixedSet[0], restMinSeconds: null, restMaxSeconds: 90 }]), false, "Rest must be fully specified or absent");
assert.equal(validWorkingSetPrescriptions([{ ...validTechnicalFailure[0], repMin: 1 }]), false, "Technical failure cannot fabricate a numeric rep target");
assert.equal(validWorkingSetPrescriptions([{ ...validFixedSet[0], setNumber: 2 }]), false, "Set numbers must be consecutive");
assert.equal(validWorkingSetPrescriptions([{ ...validFixedSet[0], unsupported: true }]), false, "Unknown instruction fields are rejected");

console.log("V2 programme proposal contract checks passed.");

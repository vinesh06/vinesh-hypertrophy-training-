import test from "node:test";
import assert from "node:assert/strict";
import {
  applyTrainingAlternative,
  buildRebuiltTrainingWeek,
  formatTrainingSet,
  isWorkingPrescriptionComplete,
  partitionTrainingSets,
  pickSlotAlternative,
  resolveScheduledTrainingSlot,
  validateTrainingSetDraft,
} from "../src/lib/training-rebuild-logic.mjs";
import { hasExplicitRebuiltTrainingRollout } from "../src/lib/training-rebuild-rollout-logic.mjs";

const workingExternal = { set_kind: "working", set_number: 1, load_kg: 60, assistance_kg: null, reps: 10, rir_actual: 2 };

test("external-load validation requires load and rejects assistance", () => {
  assert.equal(validateTrainingSetDraft("external_load_kg", workingExternal), null);
  assert.equal(validateTrainingSetDraft("external_load_kg", { ...workingExternal, load_kg: null }), "Enter a valid load in kg.");
  assert.equal(validateTrainingSetDraft("external_load_kg", { ...workingExternal, assistance_kg: 20 }), "External-load exercises cannot use assistance.");
});

test("bodyweight and assistance logging use mutually exclusive values", () => {
  const bodyweight = { ...workingExternal, load_kg: null };
  assert.equal(validateTrainingSetDraft("bodyweight", bodyweight), null);
  assert.equal(validateTrainingSetDraft("bodyweight", { ...bodyweight, load_kg: 5 }), "Bodyweight exercises do not use load or assistance.");
  assert.equal(validateTrainingSetDraft("assistance_kg", { ...bodyweight, assistance_kg: 35 }), null);
  assert.equal(validateTrainingSetDraft("assistance_kg", bodyweight), "Enter valid machine assistance in kg.");
});

test("only working sets complete a prescription", () => {
  const sets = [
    { ...workingExternal, set_kind: "warmup", set_number: 1 },
    { ...workingExternal, set_number: 1 },
    { ...workingExternal, set_number: 2 },
    { ...workingExternal, set_number: 3 },
  ];
  assert.deepEqual(partitionTrainingSets(sets).warmups.map((set) => set.set_number), [1]);
  assert.equal(isWorkingPrescriptionComplete(sets, 3), true);
  assert.equal(isWorkingPrescriptionComplete(sets.slice(0, 3), 3), false);
});

test("the requested alternative wins, then the slot default", () => {
  const alternatives = [
    { id: "barbell", is_default: true },
    { id: "dumbbell", is_default: false },
  ];
  assert.equal(pickSlotAlternative(alternatives, "dumbbell")?.id, "dumbbell");
  assert.equal(pickSlotAlternative(alternatives, "missing")?.id, "barbell");
});

test("the rebuilt schedule resolves only its persisted weekday slot", () => {
  const slots = [
    { id: "upper-a", weekday: 1 },
    { id: "lower-a", weekday: 2 },
    { id: "upper-b", weekday: 4 },
    { id: "lower-b", weekday: 6 },
  ];
  assert.equal(resolveScheduledTrainingSlot(slots, 1)?.id, "upper-a");
  assert.equal(resolveScheduledTrainingSlot(slots, 2)?.id, "lower-a");
  assert.equal(resolveScheduledTrainingSlot(slots, 4)?.id, "upper-b");
  assert.equal(resolveScheduledTrainingSlot(slots, 6)?.id, "lower-b");
  assert.equal(resolveScheduledTrainingSlot(slots, 0), null);
  assert.equal(resolveScheduledTrainingSlot(slots, 3), null);
  assert.equal(resolveScheduledTrainingSlot(slots, 5), null);
});

test("the full rebuilt week renders persisted slots and honest rest days", () => {
  const slots = [
    { id: "upper-a", weekday: 1, name: "Upper A" },
    { id: "lower-a", weekday: 2, name: "Lower A + Abs" },
    { id: "upper-b", weekday: 4, name: "Upper B" },
    { id: "lower-b", weekday: 6, name: "Lower B + Arms + Forearms" },
  ];
  assert.deepEqual(
    buildRebuiltTrainingWeek(slots).map(({ label, slot }) => [label, slot?.name || "Rest"]),
    [
      ["Monday", "Upper A"],
      ["Tuesday", "Lower A + Abs"],
      ["Wednesday", "Rest"],
      ["Thursday", "Upper B"],
      ["Friday", "Rest"],
      ["Saturday", "Lower B + Arms + Forearms"],
      ["Sunday", "Rest"],
    ],
  );
});

test("legacy routes remain selected unless both rollout approvals are true", () => {
  assert.equal(hasExplicitRebuiltTrainingRollout(undefined, undefined), false);
  assert.equal(hasExplicitRebuiltTrainingRollout("true", undefined), false);
  assert.equal(hasExplicitRebuiltTrainingRollout("true", "false"), false);
  assert.equal(hasExplicitRebuiltTrainingRollout("false", "true"), false);
  assert.equal(hasExplicitRebuiltTrainingRollout("true", "true"), true);
});

test("an actual alternative preserves the prescribed session role", () => {
  const sessionExercise = {
    id: "session-exercise",
    roleKey: "vertical-pull",
    exerciseId: "pull-up",
    exerciseNameSnapshot: "Pull-Up",
    loggingUnit: "bodyweight",
  };
  const assisted = {
    id: "assisted-pull-up-option",
    roleKey: "vertical-pull",
    isDefault: false,
    exercise: { id: "assisted-pull-up", displayName: "Assisted Pull-Up", loggingUnit: "assistance_kg", equipment: [], description: null },
  };
  assert.deepEqual(applyTrainingAlternative(sessionExercise, assisted), {
    ...sessionExercise,
    exerciseId: "assisted-pull-up",
    exerciseNameSnapshot: "Assisted Pull-Up",
    loggingUnit: "assistance_kg",
  });
});

test("set formatting identifies the actual logging semantics", () => {
  assert.equal(formatTrainingSet(workingExternal, "external_load_kg"), "60 kg × 10 · 2 RIR");
  assert.equal(formatTrainingSet({ ...workingExternal, load_kg: null }, "bodyweight"), "Bodyweight × 10 · 2 RIR");
  assert.equal(formatTrainingSet({ ...workingExternal, load_kg: null, assistance_kg: 30 }, "assistance_kg"), "30 kg assistance × 10 · 2 RIR");
});

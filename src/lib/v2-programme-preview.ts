import type {
  RebuiltTrainingProgram,
  RebuiltTrainingSlot,
  TrainingAlternative,
  TrainingWorkingSetPrescription,
} from "./training-rebuild-types";

type PreviewRole = {
  key: string;
  label: string;
  cue?: string;
  sets: TrainingWorkingSetPrescription[];
  alternative?: string;
};

const fixed = (setNumber: number, repMin: number, repMax: number, rirMin: number, rirMax: number, restMinSeconds: number | null, restMaxSeconds = restMinSeconds, loadInstruction: string | null = null, techniqueInstruction: string | null = null): TrainingWorkingSetPrescription => ({ setNumber, repMin, repMax, rirMin, rirMax, restMinSeconds, restMaxSeconds, technicalFailure: false, loadInstruction, techniqueInstruction });
const technical = (setNumber: number, techniqueInstruction: string): TrainingWorkingSetPrescription => ({ setNumber, repMin: null, repMax: null, rirMin: null, rirMax: null, restMinSeconds: null, restMaxSeconds: null, technicalFailure: true, loadInstruction: null, techniqueInstruction });

const upperA: PreviewRole[] = [
  { key: "low-incline-dumbbell-press", label: "Low-Incline Dumbbell Press — 15–30°", cue: "Drive the upper arm across the clavicular chest fibres with controlled form.", sets: [fixed(1, 12, 12, 3, 3, 90, 90, "Approximately 60% of working load."), fixed(2, 9, 9, 2, 2, 120, 120, "Approximately 80% of working load."), fixed(3, 6, 8, 1, 1, 150, 150, "Working load."), fixed(4, 8, 10, 0, 0, null, null, "Reduce load by 15%.", "Then perform 3–5 bottom-half lengthened partials.")] },
  { key: "neutral-grip-lat-pulldown", label: "Neutral-Grip Lat Pulldown", cue: "Pull through the elbows toward the hip pockets without swinging.", sets: [fixed(1, 10, 10, 2, 2, 120), fixed(2, 8, 8, 1, 1, 120), fixed(3, 6, 8, 0, 0, null, null, null, "To failure; rest 15 seconds, then 2–4 additional reps to failure.")] },
  { key: "chest-supported-row", label: "Chest-Supported Cable or Machine Row — elbows flared approximately 45°", sets: [fixed(1, 10, 10, 1, 1, 120), fixed(2, 10, 10, 1, 1, 120), fixed(3, 8, 10, 0, 1, 120)] },
  { key: "behind-back-cable-lateral-raise", label: "Behind-the-Back Cable Lateral Raises", cue: "Push outward toward the walls; avoid turning the movement into a shrug.", sets: [fixed(1, 12, 15, 1, 1, 90), fixed(2, 12, 15, 1, 1, 90), fixed(3, 12, 12, 0, 0, 90), fixed(4, 10, 12, 0, 0, null, null, null, "To failure; reduce load by 25% and continue to failure; reduce by another 25% and continue to final failure.")] },
  { key: "incline-bayesian-cable-curl", label: "Incline Bayesian Cable Curls", sets: [fixed(1, 10, 12, 0, 1, 90), fixed(2, 10, 12, 0, 1, 90), fixed(3, 10, 10, 0, 0, null, null, null, "To failure; rest 10 seconds, then 3–4 additional reps.")] },
  { key: "single-arm-overhead-cable-triceps-extension", label: "Single-Arm Overhead Cable Triceps Extensions", sets: [fixed(1, 10, 12, 0, 1, 90), fixed(2, 10, 12, 0, 1, 90), fixed(3, 10, 12, 0, 0, null, null, null, "To failure; reduce load by 30%, then 4–6 reps to failure.")] },
];

const lowerA: PreviewRole[] = [
  { key: "heels-elevated-squat", label: "Heels-Elevated Smith Machine Squats", alternative: "Heels-Elevated Barbell Squats", sets: [fixed(1, 10, 10, 3, 3, null), fixed(2, 8, 8, 2, 2, null), fixed(3, 6, 8, 1, 1, 180), fixed(4, 6, 8, 1, 1, 180)] },
  { key: "romanian-deadlift", label: "Barbell or Dumbbell Romanian Deadlifts", sets: [fixed(1, 10, 10, 1, 2, 150), fixed(2, 8, 8, 1, 2, 150), fixed(3, 8, 8, 1, 1, 150, 150, "Top set.")] },
  { key: "leg-extension", label: "Leg Extensions", sets: [fixed(1, 12, 14, 0, 1, 90), fixed(2, 12, 14, 0, 1, 90), fixed(3, 10, 12, 0, 0, null, null, null, "To failure with toes forward; immediately turn toes outward for 4–6 additional reps to failure; finish with 5 bottom-half partials.")] },
  { key: "calf-raise", label: "Seated Calf Raises", alternative: "Standing Calf Raises", cue: "Use a full two-second pause in the stretched bottom position.", sets: [fixed(1, 10, 12, 0, 0, 90), fixed(2, 10, 12, 0, 0, 90), fixed(3, 10, 12, 0, 0, 90), fixed(4, 12, 12, 0, 0, null, null, null, "To failure; rest 10 seconds, 4–6 reps; rest another 10 seconds, then final reps to failure.")] },
  { key: "kneeling-cable-rope-crunch", label: "Kneeling Cable Rope Crunches", cue: "Flex the spine and bring the rib cage toward the pelvis instead of merely hinging at the hips.", sets: [fixed(1, 12, 12, 1, 1, 60), fixed(2, 10, 10, 0, 1, 60), fixed(3, 10, 10, 0, 0, null, null, "Heavy reps.", "To failure; reduce load by 30%, then 8 reps with deep spinal flexion.")] },
];

const upperB: PreviewRole[] = [
  { key: "high-incline-dumbbell-press", label: "High-Incline Dumbbell Press", sets: [fixed(1, 10, 10, 2, 2, null), fixed(2, 8, 8, 1, 1, null), fixed(3, 6, 8, 1, 1, 150)] },
  { key: "wide-grip-lat-pulldown", label: "Wide-Grip Lat Pulldown", sets: [fixed(1, 8, 10, 1, 1, 120), fixed(2, 8, 10, 1, 1, 120), fixed(3, 8, 8, 0, 0, null, null, null, "To failure; reduce load by 25%, then 4–6 reps to failure.")] },
  { key: "flat-press", label: "Flat Dumbbell Press", alternative: "Weighted Dips", sets: [fixed(1, 8, 10, 0, 1, 120), fixed(2, 8, 10, 0, 1, 120), fixed(3, 8, 10, 0, 1, 120)] },
  { key: "rear-delt-fly", label: "Reverse Pec Deck", alternative: "Rear-Delt Cable Flyes", sets: [fixed(1, 12, 15, 0, 1, 90), fixed(2, 12, 15, 0, 1, 90), fixed(3, 12, 15, 0, 1, 90), fixed(4, 15, 15, 0, 0, null, null, null, "To failure; rest 10 seconds, then 5 additional reps to failure.")] },
  { key: "incline-dumbbell-hammer-curl", label: "Incline Dumbbell Hammer Curls", sets: [fixed(1, 10, 12, 0, 1, 90), fixed(2, 10, 12, 0, 1, 90), fixed(3, 10, 10, 0, 0, null, null, null, "To failure; reduce each dumbbell by 3 kg and continue to total failure.")] },
  { key: "cable-rope-triceps-pushdown", label: "Cable Rope Triceps Pushdowns", sets: [fixed(1, 10, 12, 0, 1, 90), fixed(2, 10, 12, 0, 1, 90), fixed(3, 10, 10, 0, 0, null, null, null, "To failure; reduce load by 25%, perform 6 reps to failure, then hold a three-second isometric lockout on the final rep.")] },
];

const lowerB: PreviewRole[] = [
  { key: "romanian-deadlift", label: "Dumbbell or Barbell Romanian Deadlifts", sets: [fixed(1, 8, 8, 2, 2, 120), fixed(2, 6, 8, 1, 1, 150), fixed(3, 6, 8, 1, 1, 150)] },
  { key: "unilateral-leg", label: "Dumbbell Walking Lunges", alternative: "Bulgarian Split Squats", sets: [fixed(1, 8, 10, 0, 1, 120, 120, "Per leg."), fixed(2, 8, 10, 0, 1, 120, 120, "Per leg."), fixed(3, 8, 10, 0, 1, 120, 120, "Per leg.")] },
  { key: "leg-curl", label: "Lying Leg Curls", alternative: "Seated Leg Curls", sets: [fixed(1, 10, 12, 0, 1, 90), fixed(2, 10, 12, 0, 1, 90), fixed(3, 10, 10, 0, 0, null, null, null, "To failure; rest 10 seconds, perform 3 additional reps, then 4 lengthened partials in the stretched position.")] },
  { key: "single-leg-calf-raise", label: "Standing Single-Leg Calf Raises", sets: [fixed(1, 12, 15, 0, 0, 90, 90, "Per leg."), fixed(2, 12, 15, 0, 0, 90, 90, "Per leg."), fixed(3, 12, 15, 0, 0, 90, 90, "Per leg."), fixed(4, 15, 15, 0, 0, null, null, "Single-leg bodyweight reps.", "To failure; immediately switch to two-leg bodyweight raises for 8 additional reps.")] },
  { key: "hanging-leg-raise", label: "Hanging Leg Raises", alternative: "Hanging Knee Raises", cue: "Use controlled posterior pelvic tilt rather than swinging.", sets: [fixed(1, 12, 15, 1, 1, 60), fixed(2, 12, 15, 1, 1, 60), technical(3, "Maximum clean reps, bringing the pelvis toward the chest, until technical failure.")] },
];

const specialization: PreviewRole[] = [
  { key: "low-incline-cable-chest-fly", label: "Low-Incline Cable Chest Flyes", sets: [fixed(1, 12, 15, 0, 1, 90), fixed(2, 12, 15, 0, 1, 90), fixed(3, 12, 12, 0, 0, null, null, null, "To failure; reduce load by 25%, then perform 6–8 reps to failure.")] },
  { key: "cable-lateral-raise", label: "Lean-Away Cable Lateral Raises", alternative: "Standing Cable Lateral Raises", sets: [fixed(1, 12, 15, 0, 1, 90), fixed(2, 12, 15, 0, 1, 90), fixed(3, 12, 15, 0, 1, 90), fixed(4, 12, 12, 0, 0, null, null, null, "To failure; reduce load by 20% and continue to failure; reduce by another 20% and continue to failure; reduce by another 20% and finish with a five-second isometric hold at the top.")] },
  { key: "rear-delt", label: "Face Pulls", alternative: "Cable Rear-Delt Crossovers", sets: [fixed(1, 12, 15, 0, 1, 90), fixed(2, 12, 15, 0, 1, 90), fixed(3, 12, 12, 0, 0, null, null, null, "To failure; rest 10 seconds, then perform 4–5 additional reps.")] },
  { key: "preacher-curl", label: "EZ-Bar Preacher Curls", alternative: "Machine Curls", sets: [fixed(1, 10, 12, 0, 1, 90), fixed(2, 10, 12, 0, 1, 90), fixed(3, 10, 10, 0, 0, null, null, null, "To failure; reduce load by 30%, then perform 5–6 reps to failure.")] },
  { key: "cross-cable-overhead-triceps-extension", label: "Cross-Cable Overhead Triceps Extensions", sets: [fixed(1, 10, 12, 0, 1, 90), fixed(2, 10, 12, 0, 1, 90), fixed(3, 10, 10, 0, 0, null, null, null, "To failure; reduce load by 25%, perform 5 reps to failure, then 4 overhead stretch partials.")] },
  { key: "seated-wrist-curl", label: "Seated Wrist Curls", cue: "Use controlled wrist flexion without bouncing or forcing the joint.", sets: [fixed(1, 12, 20, 1, 2, 60, 90), fixed(2, 12, 20, 1, 2, 60, 90)] },
  { key: "reverse-wrist-curl", label: "Reverse Wrist Curls", cue: "Use controlled movement and comfortable wrist range.", sets: [fixed(1, 15, 25, 1, 2, 60, 90), fixed(2, 15, 25, 1, 2, 60, 90)] },
];

const days = [
  [1, "Upper A", "Upper-chest shelf, lat sweep and arms", upperA],
  [2, "Lower A", "Quad sweep, posterior chain and loaded abdominal work", lowerA],
  [4, "Upper B", "Three-dimensional delts, upper back, chest and arms", upperB],
  [5, "Lower B", "Hamstring tie-ins, unilateral legs, calves and abdominal development", lowerB],
  [6, "Specialization", "Shoulder caps, upper-chest shelf, arms and forearms", specialization],
] as const;

export const v2PreviewProgram: RebuiltTrainingProgram = {
  id: "local-v2-preview",
  name: "Vinesh Hypertrophy Training V2 — Local Preview",
  startDate: "",
  programmeGuidance: [
    "Local preview only: no programme, session, set, preference, or exercise data is read from or written to Supabase.",
    "Double progression: keep the prescribed load until the top of the applicable rep range is achieved across the relevant working sets with clean technique; then increase by the smallest practical increment and build reps again.",
    "Use a controlled eccentric of approximately 2–3 seconds on every movement. Warm-up sets are separate from the prescribed working sets.",
    "Preserve prescribed rest intervals and intensity techniques; do not add unplanned sets, drop sets, rest-pause sets, or failure work.",
  ],
  cycleRestart: null,
};

export const v2PreviewSlotPlans = days.map(([weekday, name, trainingIntent, roles], dayIndex) => {
  const slot: RebuiltTrainingSlot = { id: `local-v2-slot-${weekday}`, programId: v2PreviewProgram.id, weekday, name, trainingIntent, orderIndex: dayIndex + 1 };
  const alternatives: TrainingAlternative[] = roles.flatMap((role, index) => {
    const makeOption = (suffix: string, displayName: string, isDefault: boolean): TrainingAlternative => ({
      id: `local-v2-${slot.id}-${role.key}-${suffix}`,
      roleKey: role.key,
      isDefault,
      orderIndex: index + 1,
      targetSets: role.sets.length,
      repMin: role.sets[0].repMin ?? 1,
      repMax: role.sets[0].repMax ?? 1,
      rirTarget: role.sets[0].rirMin ?? 0,
      restSeconds: role.sets[0].restMinSeconds ?? 60,
      progressionIncrementKg: null,
      prescriptionLabel: isDefault ? role.label : displayName,
      executionCue: role.cue || null,
      supersetGroup: null,
      workingSetPrescriptions: role.sets,
      exercise: { id: `local-v2-exercise-${role.key}-${suffix}`, displayName, description: null, loggingUnit: role.key === "hanging-leg-raise" ? "bodyweight" : "external_load_kg", equipment: [] },
    });
    return [makeOption("default", role.label, true), ...(role.alternative ? [makeOption("alternative", role.alternative, false)] : [])];
  });
  return { slot, alternatives };
});

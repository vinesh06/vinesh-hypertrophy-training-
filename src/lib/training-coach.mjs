/** Provider-independent coaching. History must contain completed, actual exercises. */
/** @typedef {{set_number:number, reps:number, rir_actual:number|null, load_kg:number|null, assistance_kg:number|null, set_kind?:string}} CoachSet */
/** @typedef {{exerciseId:string, completedAt:string, sets:CoachSet[]}} CoachPerformance */
/** @typedef {{exerciseId:string, loggingUnit:string, targetSets:number, repMin:number, repMax:number, rirTarget:number, progressionIncrementKg:number|null}} CoachPrescription */

/** @param {CoachPrescription} prescription @param {CoachPerformance[]} history */
export function recommendProgression(prescription, history) {
  const { exerciseId, loggingUnit, targetSets, repMin, repMax, rirTarget } = prescription;
  const performances = history.filter((entry) => entry.exerciseId === exerciseId)
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt)).slice(0, 6)
    .map((entry) => ({ ...entry, sets: entry.sets.filter((set) => set.set_kind !== "warmup").sort((a, b) => a.set_number - b.set_number) }));
  const latest = performances[0];
  const result = {
    exerciseId, decision: "insufficient_data", rirTarget, targets: /** @type {{setNumber:number, reps:number, loadKg:number|null, assistanceKg:number|null}[]} */ ([]),
    evidence: "No completed working-set performance for this exact exercise.",
    uncertainty: "Establish a baseline with the prescribed reps and RIR; no starting load can be inferred.",
    sessionsCompared: performances.length,
  };
  if (!["external_load_kg", "bodyweight", "assistance_kg"].includes(loggingUnit) || !Number.isInteger(targetSets) || targetSets < 1 || repMin < 1 || repMax < repMin || !Number.isFinite(rirTarget)) {
    return { ...result, evidence: "The exercise prescription is incomplete or invalid.", uncertainty: "Verify the programme before calculating targets." };
  }
  if (!latest?.sets.length) return result;
  const sets = latest.sets;
  const load = (/** @type {CoachSet} */ set) => loggingUnit === "assistance_kg" ? set.assistance_kg : loggingUnit === "bodyweight" ? 0 : set.load_kg;
  const complete = sets.length === targetSets && new Set(sets.map((set) => set.set_number)).size === targetSets
    && sets.every((set, index) => set.set_number === index + 1 && Number.isInteger(set.reps) && set.reps > 0
      && (loggingUnit === "bodyweight" || (load(set) !== null && Number.isFinite(load(set)) && load(set) >= 0)));
  if (!complete) return { ...result, evidence: `Latest performance contains ${sets.length} working sets; ${targetSets} prescribed.`, uncertainty: "Incomplete or inconsistent sets cannot establish readiness to increase load." };
  result.targets = sets.map((set) => ({ setNumber: set.set_number, reps: Math.min(repMax, Math.max(repMin, set.reps + 1)), loadKg: set.load_kg, assistanceKg: set.assistance_kg }));
  result.evidence = `Latest working reps: ${sets.map((set) => set.reps).join(" / ")} against ${repMin}–${repMax}, ${targetSets} sets.`;
  result.decision = "increase_reps";
  result.uncertainty = performances.length < 3 ? "A short history is a baseline, not proof of a trend or plateau." : "Compare only the same exercise, equipment setup and load convention.";
  const sameLoad = sets.every((set) => load(set) === load(sets[0]));
  const topWithEffort = sameLoad && sets.every((set) => set.reps >= repMax && set.rir_actual !== null && set.rir_actual >= rirTarget);
  if (topWithEffort) {
    const increment = prescription.progressionIncrementKg;
    if (loggingUnit === "bodyweight") {
      result.decision = "maintain";
      result.targets = result.targets.map((target) => ({ ...target, reps: repMax }));
      result.uncertainty = "Bodyweight progression does not imply adding external weight. Ask about technique or a permitted variation.";
    } else if (increment !== null && Number.isFinite(increment) && increment > 0 && (loggingUnit !== "assistance_kg" || load(sets[0]) >= increment)) {
      result.decision = loggingUnit === "assistance_kg" ? "reduce_assistance" : "increase_load";
      result.targets = result.targets.map((target) => ({ ...target, reps: repMin,
        loadKg: loggingUnit === "external_load_kg" ? Number((sets[0].load_kg + increment).toFixed(2)) : null,
        assistanceKg: loggingUnit === "assistance_kg" ? Number((sets[0].assistance_kg - increment).toFixed(2)) : null }));
      result.uncertainty = "This uses the configured increment. Confirm the equipment supports it, including per-dumbbell versus total load; technique was not measured.";
    } else {
      result.decision = "maintain";
      result.uncertainty = "Top reps and prescribed RIR achieved. Confirm the smallest available load/assistance step before a numeric increase.";
    }
    return result;
  }
  if (sets.some((set) => set.rir_actual === null || set.rir_actual < rirTarget) || !sameLoad) {
    result.decision = "maintain";
    result.targets = result.targets.map((target, index) => ({ ...target, reps: Math.min(repMax, Math.max(repMin, sets[index].reps)) }));
    result.uncertainty = !sameLoad ? "Mixed working loads are not a comparable top-of-range result. Keep each set's load separate." : "Missing RIR or effort beyond the prescribed target prevents recommending a load increase.";
  }
  const recent = performances.slice(0, 3);
  const comparable = recent.length === 3 && recent.every((entry) => entry.sets.length === targetSets && entry.sets.every((set, index) => set.set_number === index + 1 && load(set) === load(sets[0])));
  const totals = recent.map((entry) => entry.sets.reduce((sum, set) => sum + set.reps, 0));
  if (comparable && totals[0] < totals[1] && totals[1] < totals[2] && totals[0] <= totals[2] * 0.8) {
    result.decision = "review_reduction";
    result.uncertainty = "Three comparable sessions declined by at least 20% in total reps. Review technique, pain and session context before a temporary reduction; this does not prove a plateau or recovery problem.";
  }
  return result;
}

/** @param {import("./training-rebuild-types").TrainingAlternative[]} alternatives @param {string} roleKey @param {string} currentExerciseId @param {string[]} availableEquipment */
export function suggestSubstitutes(alternatives, roleKey, currentExerciseId, availableEquipment = []) {
  const equipment = availableEquipment.map((value) => value.trim().toLowerCase());
  const options = alternatives.filter((option) => option.roleKey === roleKey && option.exercise.id !== currentExerciseId
    && !/weighted.*pull.?up/i.test(option.exercise.displayName)
    && !/seated calf raise/i.test(option.exercise.displayName));
  const candidates = options.map((option) => ({ ...option, equipmentConfirmed: equipment.length > 0 && option.exercise.equipment.length > 0
    && option.exercise.equipment.every((required) => equipment.includes(required.toLowerCase())) }))
    .filter((option) => !equipment.length || option.equipmentConfirmed).slice(0, 3);
  return { candidates, clarification: equipment.length ? candidates.length ? null : "Which other equipment is available? No permitted alternative matches all stated equipment." : "Which equipment is available? These options require the listed equipment; availability is not confirmed." };
}

/** @param {CoachPerformance[]} performances @param {{exercise_id:string,muscle_name:string,contribution:string,volume_credit:number}[]} mappings */
export function summarizeMuscleCredit(performances, mappings) {
  const totals = new Map();
  const uniqueMappings = new Map();
  for (const mapping of mappings) {
    const key = `${mapping.exercise_id}:${mapping.muscle_name}`;
    if (!uniqueMappings.has(key) || mapping.contribution === "primary") uniqueMappings.set(key, mapping);
  }
  for (const performance of performances) {
    const working = performance.sets.filter((set) => set.set_kind !== "warmup").length;
    for (const mapping of uniqueMappings.values()) {
      if (mapping.exercise_id !== performance.exerciseId) continue;
      const total = totals.get(mapping.muscle_name) || { muscle: mapping.muscle_name, directSets: 0, secondaryCredit: 0 };
      if (mapping.contribution === "primary") total.directSets += working * Number(mapping.volume_credit);
      else if (mapping.contribution === "secondary") total.secondaryCredit += working * Number(mapping.volume_credit);
      totals.set(mapping.muscle_name, total);
    }
  }
  return [...totals.values()];
}

/** Explicitly read-only: even an approved/model-generated action is rejected. */
export function validateAnalystRequest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid analyst request.");
  const allowed = ["sessionId", "exerciseId", "availableEquipment", "question"];
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw new Error("The analyst cannot save changes. Only read-only questions are supported.");
  for (const key of ["sessionId", "exerciseId"]) if (value[key] !== undefined && (typeof value[key] !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value[key]))) throw new Error("Invalid workout context.");
  if (value.availableEquipment !== undefined && (!Array.isArray(value.availableEquipment) || value.availableEquipment.length > 10 || value.availableEquipment.some((item) => typeof item !== "string" || !item.trim() || item.length > 80))) throw new Error("List up to ten available equipment items.");
  if (value.question !== undefined && (typeof value.question !== "string" || value.question.length > 1000)) throw new Error("Keep the question under 1,000 characters.");
  return { sessionId: value.sessionId, exerciseId: value.exerciseId, availableEquipment: value.availableEquipment || [], question: value.question?.trim() || "" };
}

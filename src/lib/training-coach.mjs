/** Provider-independent coaching. History must contain completed, actual exercises. */
/** @typedef {{set_number:number, reps:number, rir_actual:number|null, load_kg:number|null, assistance_kg:number|null, set_kind?:string, form_clean?:boolean}} CoachSet */
/** @typedef {{exerciseId:string, occurredOn:string, sets:CoachSet[]}} CoachPerformance */
/** @typedef {{setNumber:number, repMin:number|null, repMax:number|null, rirMin:number|null, rirMax:number|null, technicalFailure:boolean}} CoachWorkingSetPrescription */
/** @typedef {{exerciseId:string, loggingUnit:string, targetSets:number, repMin:number, repMax:number, rirTarget:number, progressionIncrementKg:number|null, workingSetPrescriptions?:CoachWorkingSetPrescription[]}} CoachPrescription */

/**
 * Plain-language reason text shown next to a target, keyed by the engine's
 * decision. Kept as one table so the UI never invents its own wording.
 */
export const PROGRESSION_REASON_TEXT = {
  increase_load: "Add weight",
  reduce_assistance: "Reduce assistance",
  add_load: "Add load",
  increase_reps: "Add 1 rep per set",
  maintain: "Hold and confirm RIR",
  rebuild: "Rebuild — hold weight",
  reduce_load: "Reduce load ~10%",
  stalled: "Try a variation",
  recalibrate: "Recalibrate",
  review_reduction: "Review performance",
  insufficient_data: "",
  deload: "Deload — hold weight",
  calibration: "Find a working weight",
};

function perSetPrescription(prescription) {
  const sets = prescription.workingSetPrescriptions;
  if (!Array.isArray(sets) || sets.length === 0) return { value: null };
  if (sets.length !== prescription.targetSets) return { error: "The per-set prescription does not match the prescribed working-set count." };
  const value = sets.map((set) => ({
    setNumber: set?.setNumber,
    repMin: set?.repMin,
    repMax: set?.repMax,
    rirMin: set?.rirMin,
    rirMax: set?.rirMax,
    technicalFailure: set?.technicalFailure === true,
  }));
  if (value.some((set, index) => !Number.isInteger(set.setNumber) || set.setNumber !== index + 1)) return { error: "The per-set prescription has an invalid set order." };
  if (value.some((set) => set.technicalFailure || !Number.isInteger(set.repMin) || !Number.isInteger(set.repMax) || set.repMin < 1 || set.repMax < set.repMin || !Number.isFinite(set.rirMin) || !Number.isFinite(set.rirMax) || set.rirMin < 0 || set.rirMax < set.rirMin)) {
    return { error: "The per-set prescription has no complete numeric progression target." };
  }
  return { value };
}

function targetForSet(set, index, perSet, prescription, repsOverride) {
  const target = perSet ? perSet[index] : { repMin: prescription.repMin, repMax: prescription.repMax, rirMin: prescription.rirTarget, rirMax: prescription.rirTarget, technicalFailure: false };
  const reps = repsOverride !== undefined ? repsOverride(target, set) : Math.min(target.repMax, Math.max(target.repMin, set.reps + 1));
  return {
    setNumber: set.set_number,
    reps,
    loadKg: set.load_kg,
    assistanceKg: set.assistance_kg,
    repMin: target.repMin,
    repMax: target.repMax,
    rirMin: target.rirMin,
    rirMax: target.rirMax,
    technicalFailure: target.technicalFailure,
  };
}

function estimatedOneRm(set, load) {
  const loadValue = load(set);
  return loadValue === null || !Number.isFinite(loadValue) ? 0 : loadValue * (1 + set.reps / 30);
}

function daysBetweenDateOnly(fromIso, toIso) {
  const from = Date.parse(`${String(fromIso).slice(0, 10)}T00:00:00Z`);
  const to = Date.parse(`${String(toIso).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return Math.round((to - from) / 86400000);
}

/**
 * @param {CoachPrescription} prescription
 * @param {CoachPerformance[]} history Completed performances for this exact exercise,
 *   already excluding any deload-week sessions (the caller owns that filter so this
 *   module stays schedule/programme-agnostic).
 * @param {{ now?: string }} [context] `now` is today's Malaysia-local date (YYYY-MM-DD).
 *   When provided, a gap of 14+ days since the last performance forces recalibration.
 */
export function recommendProgression(prescription, history, context = {}) {
  const { exerciseId, loggingUnit, targetSets, repMin, repMax, rirTarget } = prescription;
  const prescriptionSets = perSetPrescription(prescription);
  const performances = history.filter((entry) => entry.exerciseId === exerciseId)
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn)).slice(0, 6)
    .map((entry) => ({ ...entry, sets: entry.sets.filter((set) => set.set_kind === "working").sort((a, b) => a.set_number - b.set_number) }));
  const latest = performances[0];
  const result = {
    exerciseId, decision: "insufficient_data", rirTarget, perSetTargets: prescriptionSets.value !== null,
    targets: /** @type {{setNumber:number, reps:number, loadKg:number|null, assistanceKg:number|null, repMin:number, repMax:number, rirMin:number, rirMax:number, technicalFailure:boolean}[]} */ ([]),
    suggestedExternalLoadKg: /** @type {number|null} */ (null),
    evidence: "No completed working-set performance for this exact exercise.",
    uncertainty: "Establish a baseline with the prescribed reps and RIR; no starting load can be inferred.",
    sessionsCompared: performances.length,
  };
  if (!["external_load_kg", "bodyweight", "assistance_kg"].includes(loggingUnit) || !Number.isInteger(targetSets) || targetSets < 1 || repMin < 1 || repMax < repMin || !Number.isFinite(rirTarget)) {
    return { ...result, evidence: "The exercise prescription is incomplete or invalid.", uncertainty: "Verify the programme before calculating targets." };
  }
  if (prescriptionSets.error) return { ...result, evidence: prescriptionSets.error, uncertainty: "Do not infer a generic target from a malformed or technical-failure set prescription." };
  if (!latest?.sets.length) return result;

  // Rule 7a: a substituted exercise has no matching history for its new exerciseId,
  // so it already lands here as insufficient_data for free — nothing further needed.
  // Rule 7b: a break of more than two weeks since the last performance forces
  // recalibration even though the exercise and history otherwise match. The
  // threshold is strictly *more* than 14 days — not >=14 — because a single
  // deload week is already excluded from this history by the caller and
  // routinely produces an exact 14-day gap (e.g. week 6 to week 8) that is
  // expected programme rhythm, not a missed break.
  if (context.now) {
    const gapDays = daysBetweenDateOnly(latest.occurredOn, context.now);
    if (gapDays !== null && gapDays > 14) {
      return {
        ...result, decision: "recalibrate",
        evidence: `The last completed performance for this exercise was ${gapDays} days ago.`,
        uncertainty: "Treat today as a new baseline: record sets and RIR at the prescribed range, but do not infer a load target from a performance this old.",
      };
    }
  }

  const sets = latest.sets;
  const load = (/** @type {CoachSet} */ set) => loggingUnit === "assistance_kg" ? set.assistance_kg : loggingUnit === "bodyweight" ? 0 : set.load_kg;
  const complete = sets.length === targetSets && new Set(sets.map((set) => set.set_number)).size === targetSets
    && sets.every((set, index) => set.set_number === index + 1 && Number.isInteger(set.reps) && set.reps > 0
      && (loggingUnit === "bodyweight" || (load(set) !== null && Number.isFinite(load(set)) && load(set) >= 0)));
  if (!complete) return { ...result, evidence: `Latest performance contains ${sets.length} working sets; ${targetSets} prescribed.`, uncertainty: "Incomplete or inconsistent sets cannot establish readiness to increase load." };

  const targetOf = (index) => prescriptionSets.value?.[index] || { repMin, repMax, rirMin: rirTarget, rirMax: rirTarget, technicalFailure: false };
  result.targets = sets.map((set, index) => targetForSet(set, index, prescriptionSets.value, prescription));
  result.evidence = prescriptionSets.value
    ? `Latest working reps: ${sets.map((set) => set.reps).join(" / ")} against the saved per-set prescription.`
    : `Latest working reps: ${sets.map((set) => set.reps).join(" / ")} against ${repMin}–${repMax}, ${targetSets} sets.`;
  const sameLoad = sets.every((set) => load(set) === load(sets[0]));

  const perSetState = sets.map((set, index) => {
    const target = targetOf(index);
    const rir = set.rir_actual;
    const rirKnown = Number.isFinite(rir);
    return {
      set, target,
      atTop: set.reps >= target.repMax,
      belowBottom: set.reps < target.repMin,
      tooHard: rirKnown && rir < target.rirMin,
      tooEasy: rirKnown && rir > target.rirMax,
      rirKnown,
    };
  });
  // Rules 2 and 3: reps reached the top of the range, with RIR at or above the
  // prescribed floor — an exact match (rule 2) or "too easy" (rule 3). Both
  // lead to the same action, so the upper RIR bound is deliberately not
  // required here (unlike the exact-range match used elsewhere in this file).
  const fullEffortConfirmed = sameLoad && perSetState.every((state) => state.atTop && state.rirKnown && !state.tooHard);

  result.decision = "increase_reps";
  result.uncertainty = performances.length < 3 ? "A short history is a baseline, not proof of a trend or plateau." : "Compare only the same exercise, equipment setup and load convention.";

  if (fullEffortConfirmed) {
    const increment = prescription.progressionIncrementKg;
    if (loggingUnit === "bodyweight") {
      // Bodyweight reps are capped; rather than dead-ending on "maintain",
      // suggest the next concrete step — add light external load or switch
      // to a weighted variant of the same movement.
      result.decision = "add_load";
      result.suggestedExternalLoadKg = 2.5;
      result.targets = result.targets.map((target) => ({ ...target, reps: target.repMax }));
      result.uncertainty = "Bodyweight reps reached the top of the range at the prescribed RIR. Add about 2.5 kg of external load next session, or switch to a weighted variant of this exercise if one is available.";
    } else if (increment !== null && Number.isFinite(increment) && increment > 0 && (loggingUnit !== "assistance_kg" || load(sets[0]) >= increment)) {
      result.decision = loggingUnit === "assistance_kg" ? "reduce_assistance" : "increase_load";
      result.targets = result.targets.map((target) => ({ ...target, reps: target.repMin,
        loadKg: loggingUnit === "external_load_kg" ? Number((sets[0].load_kg + increment).toFixed(2)) : null,
        assistanceKg: loggingUnit === "assistance_kg" ? Number((sets[0].assistance_kg - increment).toFixed(2)) : null }));
      result.uncertainty = "This uses the configured increment. Confirm the equipment supports it, including per-dumbbell versus total load.";
    } else {
      result.decision = "maintain";
      result.uncertainty = "Top reps and prescribed RIR achieved. Confirm the smallest available load/assistance step before a numeric increase.";
    }
    return result;
  }

  // Not a clean top-of-range session. Reproduce the original hold condition —
  // any unknown or out-of-range RIR (too hard or too easy), or mixed working
  // loads — then let rule 5 take priority over it for a genuine range breach.
  const anyRirOutOfRangeOrUnknown = perSetState.some((state) => !state.rirKnown || state.tooHard || state.tooEasy);
  if (anyRirOutOfRangeOrUnknown || !sameLoad) {
    result.decision = "maintain";
    result.uncertainty = !sameLoad
      ? "Mixed working loads are not a comparable top-of-range result. Keep each set's load separate."
      : perSetState.some((state) => !state.atTop && state.tooEasy)
        ? "Some sets were below the top of the range at an easier RIR than prescribed. Hold the load and push toward the RIR range as reps increase."
        : "Missing RIR or effort beyond the prescribed target prevents recommending a load increase.";
  }

  // Rule 5: any set below the bottom of a genuine range (repMax > repMin; an
  // exact single-number target has no "bottom" distinct from its top) keeps
  // the load and rebuilds. Two sessions below the bottom in a row at the same
  // load drops it by about 10% instead of repeating an unproductive rebuild.
  const belowBottomOfRange = perSetState.some((state) => state.target.repMax > state.target.repMin && state.belowBottom);
  if (belowBottomOfRange) {
    const previous = performances[1];
    const previousBelowBottom = previous?.sets.length === targetSets
      && previous.sets.some((set, index) => { const target = targetOf(index); return target.repMax > target.repMin && set.reps < target.repMin; })
      && previous.sets.every((set) => load(set) === load(sets[0]));
    if (previousBelowBottom && loggingUnit !== "bodyweight") {
      const currentLoad = load(sets[0]);
      const dropped = Number((currentLoad * 0.9).toFixed(2));
      result.decision = "reduce_load";
      result.targets = result.targets.map((target) => ({ ...target, reps: target.repMin,
        loadKg: loggingUnit === "external_load_kg" ? dropped : null,
        assistanceKg: loggingUnit === "assistance_kg" ? Number((currentLoad * 1.1).toFixed(2)) : null }));
      result.uncertainty = "Two sessions in a row fell below the bottom of the rep range at this load. The load is reduced by about 10%; confirm the smallest practical step for this equipment.";
    } else {
      result.decision = "rebuild";
      result.uncertainty = "A set fell below the bottom of the rep range. Hold the load and rebuild toward the prescribed range before progressing.";
    }
  }

  // Rule 6: three comparable sessions (same load, same set count) with no
  // added reps and, for external load, no better estimated 1RM — flag as
  // stalled rather than silently repeating a plateaued recommendation.
  // Rule 6's sharper sibling (a real decline) keeps its existing, more
  // specific "review_reduction" signal and takes priority when both match.
  const recent = performances.slice(0, 3);
  const comparable = recent.length === 3 && recent.every((entry) => entry.sets.length === targetSets && entry.sets.every((set, index) => set.set_number === index + 1 && load(set) === load(sets[0])));
  if (comparable) {
    const totals = recent.map((entry) => entry.sets.reduce((sum, set) => sum + set.reps, 0));
    const oneRms = recent.map((entry) => Math.max(...entry.sets.map((set) => estimatedOneRm(set, load))));
    const declining = totals[0] < totals[1] && totals[1] < totals[2] && totals[0] <= totals[2] * 0.8;
    const notImproving = totals[0] <= totals[1] && totals[1] <= totals[2]
      && (loggingUnit !== "external_load_kg" || (oneRms[0] <= oneRms[1] && oneRms[1] <= oneRms[2]));
    if (declining) {
      result.decision = "review_reduction";
      result.uncertainty = "Three comparable sessions declined by at least 20% in total reps. Review technique, pain and session context before a temporary reduction; this does not prove a plateau or recovery problem.";
    } else if (notImproving) {
      result.decision = "stalled";
      result.uncertainty = "Three comparable sessions showed no added reps and no better estimated strength at this load. Consider swapping this exercise for a permitted alternative.";
    }
  }

  return result;
}

/**
 * Build the explicit card target for today, aware of the 12-week cycle phase.
 * @param {CoachPrescription} prescription
 * @param {CoachPerformance[]} history Already excludes deload-week sessions.
 * @param {{ skipped?: boolean, phase?: "calibration"|"progression"|"deload", now?: string, deloadRirTarget?: number, deloadSetFraction?: number }} [state]
 */
export function createWorkoutTargetModel(prescription, history, state = {}) {
  const skipped = state === true || state?.skipped === true;
  if (skipped) return { source: "skipped", label: "Skipped", detail: "No target or progression recommendation is generated for a skipped exercise.", targets: [], decision: "skipped" };

  const baseline = Array.isArray(prescription.workingSetPrescriptions) && prescription.workingSetPrescriptions.length
    ? prescription.workingSetPrescriptions.map((set) => ({
      setNumber: set.setNumber, reps: null, repMin: set.repMin, repMax: set.repMax, rirMin: set.rirMin, rirMax: set.rirMax,
      loadKg: null, assistanceKg: null, technicalFailure: set.technicalFailure,
    }))
    : Array.from({ length: prescription.targetSets }, (_, index) => ({
      setNumber: index + 1, reps: null, repMin: prescription.repMin, repMax: prescription.repMax, rirMin: prescription.rirTarget, rirMax: prescription.rirTarget,
      loadKg: null, assistanceKg: null, technicalFailure: false,
    }));

  const phase = state?.phase || "progression";
  const history_ = Array.isArray(history) ? history : history ? [{ exerciseId: prescription.exerciseId, occurredOn: history.scheduledFor, sets: history.sets }] : [];
  const mostRecent = history_.filter((entry) => entry.exerciseId === prescription.exerciseId).sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))[0];

  if (phase === "calibration") {
    return {
      source: "calibration", decision: "calibration", label: PROGRESSION_REASON_TEXT.calibration,
      detail: "Weeks 1–2 are calibration: record every set at the prescribed rep and RIR range. No numeric target is calculated yet.",
      targets: baseline,
    };
  }

  if (phase === "deload") {
    const reducedSets = Math.max(1, Math.round(prescription.targetSets * (state?.deloadSetFraction ?? 0.6)));
    const rir = state?.deloadRirTarget ?? 3;
    const lastWorkingSet = mostRecent?.sets.find((set) => set.set_kind !== "warmup") || mostRecent?.sets[0] || null;
    const loadKg = prescription.loggingUnit === "external_load_kg" ? (lastWorkingSet?.load_kg ?? null) : null;
    const assistanceKg = prescription.loggingUnit === "assistance_kg" ? (lastWorkingSet?.assistance_kg ?? null) : null;
    const loadLabel = prescription.loggingUnit === "bodyweight" ? "bodyweight" : loadKg !== null ? `${loadKg} kg` : assistanceKg !== null ? `${assistanceKg} kg assistance` : "your last working weight";
    const targets = Array.from({ length: reducedSets }, (_, index) => ({
      setNumber: index + 1, reps: null, repMin: prescription.repMin, repMax: prescription.repMax, rirMin: rir, rirMax: rir,
      loadKg, assistanceKg, technicalFailure: false,
    }));
    return {
      source: "deload", decision: "deload", label: PROGRESSION_REASON_TEXT.deload,
      detail: `Deload week: hold ${loadLabel} for about ${reducedSets} of the usual ${prescription.targetSets} sets, stopping each set around RIR ${rir}. No progression target this week.`,
      targets,
    };
  }

  if (!mostRecent?.sets?.length) {
    return { source: "programme", decision: "insufficient_data", label: "Programme baseline", detail: "No previous completed working performance for this workout day and exercise. Follow the saved programme prescription; no load is inferred.", targets: baseline };
  }

  const recommendation = recommendProgression({
    exerciseId: prescription.exerciseId,
    loggingUnit: prescription.loggingUnit,
    targetSets: prescription.targetSets,
    repMin: prescription.repMin,
    repMax: prescription.repMax,
    rirTarget: prescription.rirTarget,
    progressionIncrementKg: prescription.progressionIncrementKg,
    workingSetPrescriptions: prescription.workingSetPrescriptions,
  }, history_, { now: state?.now });

  const labels = {
    increase_load: "Increase load",
    reduce_assistance: "Reduce assistance",
    add_load: "Add external load",
    increase_reps: "Keep load · build reps",
    maintain: "Keep load · build reps",
    rebuild: "Rebuild",
    reduce_load: "Reduce load",
    stalled: "Stalled — consider a swap",
    recalibrate: "Recalibrate",
    review_reduction: "Review performance",
    insufficient_data: "Programme target",
  };
  const hasCompleteTargets = recommendation.targets.length === prescription.targetSets;
  const blockedAtRepCapByRir = recommendation.decision === "maintain"
    && hasCompleteTargets
    && mostRecent.sets.length === prescription.targetSets
    && mostRecent.sets.every((set, index) => {
      const target = prescription.workingSetPrescriptions?.[index];
      const repMax = target?.repMax ?? prescription.repMax;
      return set.set_number === index + 1 && set.reps >= repMax;
    })
    && mostRecent.sets.some((set, index) => {
      const target = prescription.workingSetPrescriptions?.[index];
      const rirMin = target?.rirMin ?? prescription.rirTarget;
      const rirMax = target?.rirMax ?? prescription.rirTarget;
      return !Number.isFinite(set.rir_actual) || set.rir_actual < rirMin || set.rir_actual > rirMax;
    });
  return {
    source: hasCompleteTargets ? "recommendation" : "programme",
    decision: recommendation.decision,
    label: blockedAtRepCapByRir ? "Keep load · review RIR" : labels[recommendation.decision] || "Programme target",
    reasonText: PROGRESSION_REASON_TEXT[recommendation.decision] || "",
    detail: hasCompleteTargets
      ? recommendation.uncertainty
      : `Today's target remains the saved programme prescription. ${recommendation.uncertainty}`,
    targets: hasCompleteTargets ? recommendation.targets : baseline,
    lastPerformance: mostRecent,
  };
}

function compactWeight(value) {
  return Number.isFinite(value) ? value.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1") : null;
}

/**
 * The exact "Last -> Next" per-set summary line requested for the exercise card:
 * "Last: 28 kg x 10 / 9 / 8 @ RIR 2  ->  Next: 28 kg x 10 / 10 / 9"
 */
export function formatLastToNextLine(lastPerformance, targets, loggingUnit, decision) {
  if (!lastPerformance?.sets?.length || !targets?.length) return null;
  const sets = [...lastPerformance.sets].sort((a, b) => a.set_number - b.set_number);
  const lastLoad = loggingUnit === "bodyweight" ? "Bodyweight" : loggingUnit === "assistance_kg"
    ? (compactWeight(sets[0].assistance_kg) !== null ? `${compactWeight(sets[0].assistance_kg)} kg assist` : "—")
    : (compactWeight(sets[0].load_kg) !== null ? `${compactWeight(sets[0].load_kg)} kg` : "—");
  const lastReps = sets.map((set) => set.reps).join(" / ");
  const lastRir = sets[sets.length - 1]?.rir_actual;
  const nextLoad = loggingUnit === "bodyweight" ? "Bodyweight" : loggingUnit === "assistance_kg"
    ? (compactWeight(targets[0]?.assistanceKg) !== null ? `${compactWeight(targets[0].assistanceKg)} kg assist` : lastLoad)
    : (compactWeight(targets[0]?.loadKg) !== null ? `${compactWeight(targets[0].loadKg)} kg` : lastLoad);
  const nextReps = targets.map((target) => target.reps !== null && target.reps !== undefined
    ? target.reps
    : target.technicalFailure ? "max" : target.repMin === target.repMax ? target.repMin : `${target.repMin}-${target.repMax}`).join(" / ");
  const reason = PROGRESSION_REASON_TEXT[decision];
  const suffix = reason && decision !== "increase_reps" && decision !== "insufficient_data" ? ` (${reason.toLowerCase()})` : "";
  return `Last: ${lastLoad} x ${lastReps}${Number.isFinite(lastRir) ? ` @ RIR ${lastRir}` : ""}  ->  Next: ${nextLoad} x ${nextReps}${suffix}`;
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
    const working = performance.sets.filter((set) => set.set_kind === "working").length;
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

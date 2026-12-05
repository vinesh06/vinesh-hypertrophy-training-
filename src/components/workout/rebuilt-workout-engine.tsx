"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ui/progress-bar";
import { applyTrainingAlternative, createTrainingRequestId, formatTrainingSet, isTrainingSessionExerciseResolved, isWorkingPrescriptionComplete, partitionTrainingSets, validateSubstitutionConfirmation, validateTrainingSetDraft } from "@/lib/training-rebuild-logic.mjs";
import { createWorkoutTargetModel, formatLastToNextLine } from "@/lib/training-coach.mjs";
import type { RebuiltPreviousPerformanceState, TrainingAlternative, TrainingSessionExercise, TrainingSetDraft, TrainingSetLog, TrainingWorkingSetPrescription } from "@/lib/training-rebuild-types";
import { RestTimer } from "./rest-timer";

type SaveResult = { success: boolean; message?: string };
type SubstitutionConfirmation = { reason: string; expectedRevision: number; requestId: string; saveAsPreference: boolean };
function restText(minimum: number | null, maximum: number | null) {
  if (minimum === null || maximum === null) return "Rest not separately specified";
  const format = (seconds: number) => seconds % 60 === 0 ? `${seconds / 60} min` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return minimum === maximum ? `${format(minimum)} rest` : `${format(minimum)}–${format(maximum)} rest`;
}

function effortText(prescription: TrainingWorkingSetPrescription) {
  if (prescription.technicalFailure) return "Technical failure";
  return prescription.rirMin === prescription.rirMax ? `${prescription.rirMin} RIR` : `${prescription.rirMin}–${prescription.rirMax} RIR`;
}

function repsText(prescription: TrainingWorkingSetPrescription) {
  return prescription.technicalFailure ? "Maximum clean reps" : prescription.repMin === prescription.repMax ? String(prescription.repMin) : `${prescription.repMin}–${prescription.repMax}`;
}

function initialRir(prescription: TrainingWorkingSetPrescription) {
  return prescription.rirMin !== null && prescription.rirMin === prescription.rirMax ? String(prescription.rirMin) : "";
}

function prescriptionFor(exercise: TrainingSessionExercise, setNumber: number): TrainingWorkingSetPrescription {
  return exercise.workingSetPrescriptions.find((item) => item.setNumber === setNumber) || {
    setNumber,
    repMin: exercise.repMin,
    repMax: exercise.repMax,
    rirMin: exercise.rirTarget,
    rirMax: exercise.rirTarget,
    restMinSeconds: exercise.restSeconds,
    restMaxSeconds: exercise.restSeconds,
    technicalFailure: false,
    loadInstruction: null,
    techniqueInstruction: null,
  };
}

function LoadField({
  loggingUnit,
  value,
  onChange,
}: {
  loggingUnit: TrainingSessionExercise["loggingUnit"];
  value: string;
  onChange: (value: string) => void;
}) {
  if (loggingUnit === "bodyweight") {
    return <div className="rounded-lg border border-white/[0.08] bg-white/[0.035] px-3 py-2"><p className="text-[10px] font-bold tracking-wide text-zinc-500">LOAD</p><p className="mt-1 text-sm font-semibold text-zinc-200">Bodyweight</p></div>;
  }
  const assistance = loggingUnit === "assistance_kg";
  return <label className="block text-[10px] font-bold tracking-wide text-zinc-500">{assistance ? "ASSISTANCE (KG)" : "LOAD (KG)"}<input aria-label={assistance ? "Assistance in kilograms" : "Load in kilograms"} value={value} onChange={(event) => onChange(event.target.value)} type="number" min="0" max={assistance ? 500 : 2000} step="0.25" inputMode="decimal" className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-base font-semibold text-white outline-none focus:border-lime-300/60" /></label>;
}

function TrainingSetForm({
  exercise,
  kind,
  setNumber,
  prescription,
  saving,
  onSave,
  initialSet,
  onSaved,
  onCancel,
}: {
  exercise: TrainingSessionExercise;
  kind: TrainingSetDraft["set_kind"];
  setNumber: number;
  prescription: TrainingWorkingSetPrescription;
  saving: boolean;
  onSave: (draft: TrainingSetDraft) => Promise<SaveResult>;
  initialSet?: TrainingSetLog;
  onSaved?: () => void;
  onCancel?: () => void;
}) {
  const initialLoad = exercise.loggingUnit === "external_load_kg" ? initialSet?.load_kg : exercise.loggingUnit === "assistance_kg" ? initialSet?.assistance_kg : null;
  const [load, setLoad] = useState(initialLoad === null || initialLoad === undefined ? "" : String(initialLoad));
  const [reps, setReps] = useState(initialSet ? String(initialSet.reps) : "");
  const [rir, setRir] = useState(initialSet?.rir_actual === null || initialSet?.rir_actual === undefined ? (kind === "working" ? initialRir(prescription) : "") : String(initialSet.rir_actual));
  const [notes, setNotes] = useState(initialSet?.notes || "");
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const parsedLoad = load.trim() === "" ? null : Number(load);
    const parsedReps = Number(reps);
    const parsedRir = rir.trim() === "" ? null : Number(rir);
    const draft: TrainingSetDraft = {
      set_kind: kind,
      set_number: setNumber,
      load_kg: exercise.loggingUnit === "external_load_kg" ? parsedLoad : null,
      assistance_kg: exercise.loggingUnit === "assistance_kg" ? parsedLoad : null,
      reps: parsedReps,
      rir_actual: parsedRir,
      notes: notes.trim() || null,
    };
    const validationError = validateTrainingSetDraft(exercise.loggingUnit, draft);
    if (validationError) return setError(validationError);
    setError(null);
    const result = await onSave(draft);
    if (!result.success) return setError(result.message || "Set could not be saved. Try again.");
    if (initialSet) {
      onSaved?.();
      return;
    }
    setLoad(""); setReps(""); setRir(kind === "working" ? initialRir(prescription) : "");
    setNotes("");
  }

  return <div className="mt-3 rounded-xl border border-white/[0.08] bg-black/15 p-3"><div className="mb-3 flex items-center justify-between gap-3"><p className="text-xs font-bold tracking-wide text-zinc-300">{initialSet ? "EDIT " : ""}{kind === "warmup" ? "WARM-UP" : "WORKING"} SET {setNumber}</p>{kind === "working" ? <span className="text-xs text-zinc-500">{repsText(prescription)} · {effortText(prescription)} · {restText(prescription.restMinSeconds, prescription.restMaxSeconds)}</span> : null}</div>{kind === "working" && (prescription.loadInstruction || prescription.techniqueInstruction) ? <div className="mb-3 rounded-lg border border-sky-300/15 bg-sky-300/[0.04] px-3 py-2 text-xs leading-5 text-sky-50">{prescription.loadInstruction ? <p>{prescription.loadInstruction}</p> : null}{prescription.techniqueInstruction ? <p className={prescription.loadInstruction ? "mt-1" : ""}>{prescription.techniqueInstruction}</p> : null}</div> : null}<div className="grid grid-cols-3 gap-2"><LoadField loggingUnit={exercise.loggingUnit} value={load} onChange={setLoad} /><label className="block text-[10px] font-bold tracking-wide text-zinc-500">REPS<input aria-label={`${kind} set ${setNumber} reps`} value={reps} onChange={(event) => setReps(event.target.value)} type="number" min="1" max="200" step="1" inputMode="numeric" className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-base font-semibold text-white outline-none focus:border-lime-300/60" /></label><label className="block text-[10px] font-bold tracking-wide text-zinc-500">RIR<input aria-label={`${kind} set ${setNumber} RIR`} value={rir} onChange={(event) => setRir(event.target.value)} type="number" min="0" max="10" step="0.5" inputMode="decimal" className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-base font-semibold text-white outline-none focus:border-lime-300/60" /></label></div><label className="mt-3 block text-[10px] font-bold tracking-wide text-zinc-500">NOTES <span className="font-normal normal-case">optional</span><input aria-label={`${kind} set ${setNumber} notes`} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={400} className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-sm text-white outline-none focus:border-lime-300/60" /></label>{error ? <p role="alert" className="mt-2 text-xs text-red-300">{error}</p> : null}<div className="mt-3 flex gap-2"><Button loading={saving} onClick={submit} className="flex-1">{initialSet ? "Save changes" : `Save ${kind === "warmup" ? "warm-up" : "working"} set`}</Button>{onCancel ? <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button> : null}</div></div>;
}

function RebuiltWorkoutExerciseCard({
  exercise,
  logs,
  previous,
  saving,
  sessionActive,
  onSaveSet,
  onSetSkipped,
  onSelectAlternative,
}: {
  exercise: TrainingSessionExercise;
  logs: TrainingSetLog[];
  previous: RebuiltPreviousPerformanceState[];
  saving: boolean;
  sessionActive: boolean;
  onSaveSet: (sessionExerciseId: string, draft: TrainingSetDraft, startRestTimer?: boolean) => Promise<SaveResult>;
  onSetSkipped?: (sessionExerciseId: string, isSkipped: boolean, reason: string | null) => Promise<SaveResult>;
  onSelectAlternative?: (sessionExerciseId: string, alternative: TrainingAlternative, confirmation: SubstitutionConfirmation) => Promise<SaveResult & { selectionRevision?: number }>;
}) {
  const { warmups, working } = partitionTrainingSets(logs);
  const complete = isWorkingPrescriptionComplete(logs, exercise.targetSets);
  const skipped = Boolean(exercise.skippedAt);
  const previousState = previous[0] || { status: "none" as const };
  const previousPerformance = previousState.status === "available" ? previousState.performance : null;
  const previousAmbiguity = previousState.status === "ambiguous" ? previousState.message : undefined;
  const previousError = previousState.status === "unavailable" ? previousState.message : undefined;
  // `previous` can hold several recent completed sessions (newest first, not
  // just the latest); feeding all of them lets the engine apply progression
  // rules that compare 2-3 sessions (rule 5's two-sessions-below-range drop,
  // rule 6's three-session plateau), not only the single most recent one.
  const history = previous.flatMap((state) => state.status === "available"
    ? [{ exerciseId: state.performance.exerciseId, occurredOn: state.performance.scheduledFor, sets: state.performance.sets }]
    : []);
  const targetModel = createWorkoutTargetModel({
    exerciseId: exercise.exerciseId,
    loggingUnit: exercise.loggingUnit,
    targetSets: exercise.targetSets,
    repMin: exercise.repMin,
    repMax: exercise.repMax,
    rirTarget: exercise.rirTarget,
    progressionIncrementKg: exercise.progressionIncrementKg,
    workingSetPrescriptions: exercise.workingSetPrescriptions,
  }, history, { skipped });
  const targetDetail = targetModel.source === "programme"
    ? previousAmbiguity || (previousError
      ? "Previous performance could not be loaded. Follow the saved programme prescription; no load recommendation is shown."
      : targetModel.detail)
    : targetModel.detail;
  const lastToNextLine = previousPerformance
    ? formatLastToNextLine(previousPerformance, targetModel.targets, exercise.loggingUnit, targetModel.decision)
    : null;
  const selectedAlternative = exercise.alternatives.find((alternative) => alternative.exercise.id === exercise.exerciseId);
  const hasLoggedSets = logs.length > 0;
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [pendingAlternative, setPendingAlternative] = useState<TrainingAlternative | null>(null);
  const [reason, setReason] = useState("");
  const [saveAsPreference, setSaveAsPreference] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [editingSetKey, setEditingSetKey] = useState<string | null>(null);
  const [skipReason, setSkipReason] = useState("");
  const [skipRequested, setSkipRequested] = useState(false);
  const [confirmingSkip, setConfirmingSkip] = useState(false);
  const [skipError, setSkipError] = useState<string | null>(null);

  function requestAlternative(id: string) {
    const alternative = exercise.alternatives.find((item) => item.id === id);
    if (!alternative || !onSelectAlternative || alternative.exercise.id === exercise.exerciseId) return;
    const nextRequestId = createTrainingRequestId();
    if (!nextRequestId) {
      setPendingAlternative(null);
      setSelectionError("Your browser cannot create a secure swap request. Use a current HTTPS browser and try again.");
      return;
    }
    setSelectionError(null); setReason(""); setSaveAsPreference(false); setPendingAlternative(alternative); setRequestId(nextRequestId);
  }

  function cancelPending() {
    setPendingAlternative(null); setReason(""); setSaveAsPreference(false); setRequestId(null); setSelectionError(null);
  }

  async function confirmAlternative() {
    if (!pendingAlternative || !onSelectAlternative) return;
    const confirmation = { reason: reason.trim(), expectedRevision: exercise.selectionRevision, requestId: requestId || "", saveAsPreference };
    const validationError = validateSubstitutionConfirmation(confirmation);
    if (validationError) { setSelectionError(validationError); return; }
    setConfirming(true); setSelectionError(null);
    const result = await onSelectAlternative(exercise.id, pendingAlternative, confirmation);
    setConfirming(false);
    if (!result.success) {
      setSelectionError(result.message || "Could not confirm this substitution.");
      if (/refresh/i.test(result.message || "")) setPendingAlternative(null);
      return;
    }
    cancelPending();
  }

  async function saveSkip(isSkipped: boolean) {
    if (!onSetSkipped) return;
    setConfirmingSkip(true); setSkipError(null);
    const result = await onSetSkipped(exercise.id, isSkipped, isSkipped ? skipReason : null);
    setConfirmingSkip(false);
    if (!result.success) {
      setSkipError(result.message || "This exercise could not be updated.");
      return;
    }
    setSkipReason(""); setSkipRequested(false);
  }

  const nextWorkingPrescription = prescriptionFor(exercise, working.length + 1);
  function setKey(set: TrainingSetLog) {
    return `${set.set_kind}-${set.set_number}`;
  }

  function loggedSet(set: TrainingSetLog) {
    const key = setKey(set);
    if (editingSetKey === key) {
      return <TrainingSetForm key={`edit-${key}`} exercise={exercise} kind={set.set_kind} setNumber={set.set_number} prescription={prescriptionFor(exercise, set.set_number)} saving={saving} initialSet={set} onSave={(draft) => onSaveSet(exercise.id, draft, false)} onSaved={() => setEditingSetKey(null)} onCancel={() => setEditingSetKey(null)} />;
    }
    return <div className="flex min-h-11 items-center justify-between gap-2" key={set.id || key}><div><p className="text-sm text-zinc-200">{formatTrainingSet(set, exercise.loggingUnit)}</p>{set.notes ? <p className="mt-1 text-xs text-zinc-500">{set.notes}</p> : null}</div>{sessionActive ? <Button type="button" variant="ghost" className="shrink-0" disabled={saving} onClick={() => setEditingSetKey(key)}>Edit</Button> : null}</div>;
  }
  const stateLabel = skipped ? "SKIPPED" : complete ? "COMPLETED" : hasLoggedSets ? "IN PROGRESS" : "NOT STARTED";
  return <Card className="p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-[10px] font-bold tracking-[0.15em] text-zinc-500">EXERCISE {exercise.orderIndex}</p><h2 className="mt-1 truncate text-lg font-semibold tracking-tight text-white">{exercise.prescriptionLabel || exercise.exerciseNameSnapshot}</h2><p className="mt-1 text-sm text-zinc-400">{exercise.targetSets} prescribed working sets</p></div><Badge className={skipped ? "border-amber-300/20 bg-amber-300/10 text-amber-100" : complete ? "" : "border-white/10 bg-white/[0.05] text-zinc-400"}>{stateLabel}</Badge></div>
    {exercise.executionCue ? <p className="mt-3 rounded-xl border border-lime-300/10 bg-lime-300/[0.04] px-3 py-2 text-sm leading-6 text-lime-50"><span className="font-semibold">Cue: </span>{exercise.executionCue}</p> : null}
    {exercise.workingSetPrescriptions.length ? <ol className="mt-3 space-y-2">{exercise.workingSetPrescriptions.map((item) => <li key={item.setNumber} className="rounded-lg border border-white/[0.07] bg-black/15 px-3 py-2 text-xs leading-5 text-zinc-300"><span className="font-semibold text-zinc-100">Set {item.setNumber}: {repsText(item)} · {effortText(item)} · {restText(item.restMinSeconds, item.restMaxSeconds)}</span>{item.loadInstruction ? <p>{item.loadInstruction}</p> : null}{item.techniqueInstruction ? <p className={item.loadInstruction ? "mt-1 text-sky-100" : "text-sky-100"}>{item.techniqueInstruction}</p> : null}</li>)}</ol> : null}
    {!skipped && exercise.alternatives.length > 1 ? <div className="mt-4"><label className="text-[10px] font-bold tracking-[0.14em] text-zinc-500">ACTUAL EXERCISE PERFORMED<select aria-label={`Actual exercise for ${exercise.exerciseNameSnapshot}`} disabled={hasLoggedSets || !onSelectAlternative || confirming} value={selectedAlternative?.id || ""} onChange={(event) => requestAlternative(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-lime-300/60 disabled:cursor-not-allowed disabled:opacity-60">{exercise.alternatives.map((alternative) => <option value={alternative.id} key={alternative.id}>{alternative.exercise.displayName}{alternative.isDefault ? " · default" : ""}</option>)}</select></label><p className="mt-1.5 text-xs leading-5 text-zinc-500">{hasLoggedSets ? "Exercise selection is locked after the first set so performance history remains exercise-specific." : "Changing an exercise requires confirmation and records the actual exercise performed."}</p>{pendingAlternative ? <div className="mt-3 rounded-xl border border-sky-300/20 bg-sky-300/[0.05] p-3"><p className="text-sm font-semibold text-sky-100">Confirm {pendingAlternative.exercise.displayName}</p><p className="mt-1 text-xs leading-5 text-zinc-400">Your original prescription stays in the audit trail. This change applies only to this session unless you explicitly save a future preference.</p><label className="mt-3 block text-[10px] font-bold tracking-wide text-zinc-400">REASON <span className="font-normal normal-case">required for the session audit</span><textarea required value={reason} onChange={(event) => setReason(event.target.value)} maxLength={400} placeholder="For example: machine unavailable" className="mt-1 min-h-20 w-full rounded-lg border border-white/10 bg-black/20 p-2 text-sm text-white outline-none focus:border-sky-300/60" /></label><label className="mt-3 flex min-h-11 items-center gap-2 text-sm text-zinc-300"><input type="checkbox" checked={saveAsPreference} onChange={(event) => setSaveAsPreference(event.target.checked)} /> Use this alternative for this role in future sessions</label><div className="mt-3 flex flex-wrap gap-2"><Button loading={confirming} onClick={confirmAlternative}>Confirm substitution</Button><Button variant="secondary" disabled={confirming} onClick={cancelPending}>Cancel</Button></div></div> : null}{selectionError ? <p role="alert" className="mt-2 text-xs text-red-300">{selectionError}</p> : null}</div> : null}
    {!skipped ? <div className="mt-4 rounded-xl border border-sky-300/20 bg-sky-300/[0.06] p-3">
      <div className="flex items-center justify-between gap-3"><p className="text-[10px] font-bold tracking-[0.14em] text-sky-100">TODAY&apos;S TARGET</p><span className="rounded-full border border-sky-200/10 bg-sky-200/[0.06] px-2 py-1 text-[10px] font-bold text-sky-100">{targetModel.label.toUpperCase()}</span></div>
      <p className="mt-2 text-xs leading-5 text-zinc-300">{targetDetail}</p>
      {lastToNextLine ? <p className="mt-2 rounded-lg border border-sky-200/[0.08] bg-black/15 px-3 py-2 text-xs font-medium text-sky-50">{lastToNextLine}</p> : null}
      <ol className="mt-3 space-y-2">{targetModel.targets.map((target) => {
        const load = exercise.loggingUnit === "bodyweight" ? "Bodyweight" : exercise.loggingUnit === "assistance_kg" ? target.assistanceKg === null ? "No load inferred" : `Assistance ${target.assistanceKg.toFixed(2).replace(/\.00$/, "")} kg` : target.loadKg === null ? "No load inferred" : `${target.loadKg.toFixed(2).replace(/\.00$/, "")} kg`;
        const reps = target.reps === null ? target.technicalFailure ? "Maximum clean reps" : target.repMin === target.repMax ? `${target.repMin} reps` : `${target.repMin}–${target.repMax} reps` : `${target.reps} reps`;
        const rir = target.rirMin === null ? "Technical failure" : target.rirMin === target.rirMax ? `${target.rirMin} RIR` : `${target.rirMin}–${target.rirMax} RIR`;
        return <li key={target.setNumber} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200/[0.08] bg-black/15 px-3 py-2 text-xs"><span className="font-semibold text-zinc-100">Set {target.setNumber} · {reps} · {rir}</span><span className="text-sky-100">{load}</span></li>;
      })}</ol>
    </div> : null}
    <div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-white/[0.07] bg-black/15 p-3"><p className="text-[10px] font-bold tracking-[0.14em] text-zinc-500">WARM-UPS</p>{warmups.length ? <div className="mt-2 space-y-1.5">{warmups.map(loggedSet)}</div> : <p className="mt-2 text-sm text-zinc-500">Optional; excluded from PRs and progression.</p>}</div><div className="rounded-xl border border-lime-300/10 bg-lime-300/[0.04] p-3"><p className="text-[10px] font-bold tracking-[0.14em] text-lime-200">WORKING SETS</p>{working.length ? <div className="mt-2 space-y-1.5">{working.map(loggedSet)}</div> : <p className="mt-2 text-sm text-zinc-500">These sets drive exercise history and progression.</p>}</div></div>
    {previousAmbiguity ? <div role="status" className="mt-4 rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-3"><p className="text-[10px] font-bold tracking-[0.14em] text-amber-100">PREVIOUS PERFORMANCE AMBIGUOUS</p><p className="mt-1 text-xs text-zinc-400">{previousAmbiguity}</p></div> : previousError ? <div role="status" className="mt-4 rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-3"><p className="text-[10px] font-bold tracking-[0.14em] text-amber-100">PREVIOUS PERFORMANCE UNAVAILABLE</p><p className="mt-1 text-xs text-zinc-400">{previousError}</p></div> : previousPerformance ? <div className="mt-4 rounded-xl border border-white/[0.09] bg-black/20 p-3"><p className="text-[10px] font-bold tracking-[0.14em] text-zinc-400">PREVIOUS PERFORMANCE · {exercise.exerciseNameSnapshot.toUpperCase()} · {previousPerformance.scheduledFor}</p><p className="mt-2 text-sm text-zinc-200">{previousPerformance.sets.map((set) => formatTrainingSet({ ...set, sessionExerciseId: "previous" }, exercise.loggingUnit)).join(" · ")}</p></div> : <p className="mt-4 rounded-xl border border-dashed border-white/[0.1] bg-black/10 px-3 py-3 text-sm text-zinc-500">No previous completed working performance for this workout day and exercise. Today starts from the programmed baseline.</p>}
    {skipped ? <div className="mt-4 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-3"><p className="text-sm font-medium text-amber-100">This exercise was skipped. It does not add training volume, working sets, personal records, or progression exposure.</p>{exercise.skippedReason ? <p className="mt-1 text-sm text-zinc-300">Reason: {exercise.skippedReason}</p> : null}{sessionActive ? <Button type="button" variant="secondary" className="mt-3" loading={confirmingSkip} onClick={() => void saveSkip(false)}>Undo skip</Button> : null}</div> : sessionActive && !complete ? <div className="mt-4 space-y-3"><div className="grid gap-3 lg:grid-cols-2"><TrainingSetForm exercise={exercise} kind="warmup" setNumber={warmups.length + 1} prescription={prescriptionFor(exercise, warmups.length + 1)} saving={saving} onSave={(draft) => onSaveSet(exercise.id, draft)} /><TrainingSetForm key={`working-${working.length + 1}`} exercise={exercise} kind="working" setNumber={working.length + 1} prescription={nextWorkingPrescription} saving={saving} onSave={(draft) => onSaveSet(exercise.id, draft)} /></div>{!hasLoggedSets && onSetSkipped ? <div className="rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-3">{skipRequested ? <><p className="text-sm font-medium text-amber-100">Skip this exercise?</p><p className="mt-1 text-xs leading-5 text-zinc-400">No sets will be recorded. You can undo this while the workout is active.</p><label className="mt-3 block text-[10px] font-bold tracking-wide text-zinc-400">REASON <span className="font-normal normal-case">optional</span><textarea value={skipReason} onChange={(event) => setSkipReason(event.target.value)} maxLength={400} placeholder="For example: time constraints" className="mt-1 min-h-20 w-full rounded-lg border border-white/10 bg-black/20 p-2 text-sm text-white outline-none focus:border-amber-300/60" /></label><div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="secondary" loading={confirmingSkip} onClick={() => void saveSkip(true)}>Confirm skip</Button><Button type="button" variant="ghost" disabled={confirmingSkip} onClick={() => { setSkipRequested(false); setSkipError(null); }}>Cancel</Button></div></> : <><p className="text-sm font-medium text-amber-100">Need to skip this exercise?</p><p className="mt-1 text-xs leading-5 text-zinc-400">Skipping records no sets and keeps the prescribed exercise in the session history.</p><Button type="button" variant="secondary" className="mt-3" onClick={() => setSkipRequested(true)}>Skip exercise</Button></>}{skipError ? <p role="alert" className="mt-2 text-xs text-red-300">{skipError}</p> : null}</div> : hasLoggedSets ? <p className="rounded-xl border border-white/[0.08] bg-black/15 px-3 py-2 text-sm text-zinc-400">An exercise with logged sets cannot be skipped. Existing performance is preserved.</p> : null}</div> : !complete ? <p className="mt-4 rounded-xl border border-white/[0.08] bg-black/15 px-3 py-2 text-sm text-zinc-400">This completed workout can no longer be edited.</p> : <p className="mt-4 rounded-xl border border-lime-300/15 bg-lime-300/[0.07] px-3 py-2 text-sm font-medium text-lime-100">Working prescription complete.</p>}</Card>;
}

export function RebuiltWorkoutEngine({
  title,
  exercises,
  initialLogs,
  previousWorkingSets,
  onSaveSet,
  onSetExerciseSkipped,
  onSelectAlternative,
  onCompleteSession,
  onSetSaved,
  onAlternativeSelected,
  onSessionCompleted,
}: {
  title: string;
  exercises: TrainingSessionExercise[];
  initialLogs: TrainingSetLog[];
  previousWorkingSets: Record<string, RebuiltPreviousPerformanceState[]>;
  onSaveSet: (sessionExerciseId: string, draft: TrainingSetDraft) => Promise<SaveResult & { saved?: TrainingSetLog }>;
  onSetExerciseSkipped?: (sessionExerciseId: string, isSkipped: boolean, reason: string | null) => Promise<SaveResult & { skippedAt?: string | null; skippedReason?: string | null }>;
  onSelectAlternative?: (sessionExerciseId: string, alternative: TrainingAlternative, confirmation: SubstitutionConfirmation) => Promise<SaveResult & { selectionRevision?: number }>;
  onCompleteSession?: () => Promise<SaveResult>;
  onSetSaved?: (set: TrainingSetLog) => void;
  onAlternativeSelected?: (sessionExerciseId: string, alternative: TrainingAlternative) => void;
  onSessionCompleted?: () => void;
}) {
  const [sessionExercises, setSessionExercises] = useState(exercises);
  const [logs, setLogs] = useState(initialLogs);
  const [savingExerciseId, setSavingExerciseId] = useState<string | null>(null);
  const [timer, setTimer] = useState<{ label: string; seconds: number } | null>(null);
  const [completing, setCompleting] = useState(false);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [completedSession, setCompletedSession] = useState(false);
  const completed = useMemo(() => sessionExercises.filter((exercise) => isWorkingPrescriptionComplete(logs.filter((log) => log.sessionExerciseId === exercise.id), exercise.targetSets)).length, [sessionExercises, logs]);
  const skipped = useMemo(() => sessionExercises.filter((exercise) => Boolean(exercise.skippedAt)).length, [sessionExercises]);
  const resolved = useMemo(() => sessionExercises.filter((exercise) => isTrainingSessionExerciseResolved(exercise, logs.filter((log) => log.sessionExerciseId === exercise.id))).length, [sessionExercises, logs]);

  async function saveSet(sessionExerciseId: string, draft: TrainingSetDraft, startRestTimer = true): Promise<SaveResult> {
    if (completedSession) return { success: false, message: "This completed workout can no longer be edited." };
    if (sessionExercises.find((exercise) => exercise.id === sessionExerciseId)?.skippedAt) return { success: false, message: "This exercise is skipped. Undo the skip before logging sets." };
    setSavingExerciseId(sessionExerciseId);
    const result = await onSaveSet(sessionExerciseId, draft);
    setSavingExerciseId(null);
    if (result.success && result.saved) {
      setLogs((current) => [...current.filter((log) => !(log.sessionExerciseId === sessionExerciseId && log.set_kind === result.saved?.set_kind && log.set_number === result.saved?.set_number)), result.saved!]);
      onSetSaved?.(result.saved);
      const exercise = sessionExercises.find((item) => item.id === sessionExerciseId);
      if (startRestTimer && exercise && draft.set_kind === "working") {
        const prescription = prescriptionFor(exercise, draft.set_number);
        if (prescription.restMinSeconds !== null && prescription.restMinSeconds === prescription.restMaxSeconds) setTimer({ label: exercise.prescriptionLabel || exercise.exerciseNameSnapshot, seconds: prescription.restMinSeconds });
      }
    }
    return result;
  }

  async function setExerciseSkipped(sessionExerciseId: string, isSkipped: boolean, reason: string | null): Promise<SaveResult> {
    if (completedSession) return { success: false, message: "This completed workout can no longer be edited." };
    if (!onSetExerciseSkipped) return { success: false, message: "Exercise skipping is unavailable." };
    setSavingExerciseId(sessionExerciseId);
    const result = await onSetExerciseSkipped(sessionExerciseId, isSkipped, reason);
    setSavingExerciseId(null);
    if (result.success) setSessionExercises((current) => current.map((exercise) => exercise.id === sessionExerciseId ? { ...exercise, skippedAt: result.skippedAt ?? null, skippedReason: result.skippedReason ?? null } : exercise));
    return result;
  }

  async function selectAlternative(sessionExerciseId: string, alternative: TrainingAlternative, confirmation: SubstitutionConfirmation): Promise<SaveResult & { selectionRevision?: number }> {
    if (!onSelectAlternative) return { success: false, message: "Exercise selection is unavailable." };
    const result = await onSelectAlternative(sessionExerciseId, alternative, confirmation);
    if (result.success) {
      setSessionExercises((current) => current.map((exercise) => exercise.id === sessionExerciseId ? { ...applyTrainingAlternative(exercise, alternative), selectionRevision: result.selectionRevision ?? exercise.selectionRevision } : exercise));
      onAlternativeSelected?.(sessionExerciseId, alternative);
    }
    return result;
  }

  async function completeSession() {
    if (!onCompleteSession) return;
    setCompletionError(null);
    setCompleting(true);
    const result = await onCompleteSession();
    setCompleting(false);
    if (result.success) {
      setCompletedSession(true);
      setTimer(null);
      onSessionCompleted?.();
    } else {
      setCompletionError(result.message || "Workout completion could not be saved.");
    }
  }

  return <div className="mx-auto max-w-3xl space-y-5 pb-10"><Card className="sticky top-3 z-20 border-white/[0.12] bg-[#11151b]/95 p-4 backdrop-blur"><p className="text-[10px] font-bold tracking-[0.17em] text-lime-300">WORKOUT IN PROGRESS</p><h1 className="mt-1 text-2xl font-semibold tracking-tight">{title}</h1><div className="mt-4"><ProgressBar value={sessionExercises.length ? (resolved / sessionExercises.length) * 100 : 0} label={`${completed} complete · ${skipped} skipped · ${resolved} / ${sessionExercises.length} resolved`} /></div></Card>{completedSession ? <Card className="border-lime-300/20 bg-lime-300/[0.06]"><p className="text-sm font-semibold text-lime-100">Workout complete</p><p className="mt-1 text-sm text-zinc-400">The completed session is recorded for rebuilt history and analytics.</p></Card> : null}{sessionExercises.map((exercise) => <RebuiltWorkoutExerciseCard key={exercise.id} exercise={exercise} logs={logs.filter((log) => log.sessionExerciseId === exercise.id)} previous={previousWorkingSets[exercise.exerciseId] || []} saving={savingExerciseId === exercise.id} sessionActive={!completedSession} onSaveSet={saveSet} onSetSkipped={setExerciseSkipped} onSelectAlternative={selectAlternative} />)}{onCompleteSession && !completedSession ? <Card className="text-center"><p className="text-xs font-bold tracking-[0.15em] text-zinc-500">WORKOUT STATUS</p>{resolved === sessionExercises.length && sessionExercises.length ? <Button loading={completing} onClick={completeSession} className="mt-3 w-full sm:w-auto">Finish workout</Button> : <p className="mt-2 text-sm text-zinc-500">Complete or explicitly skip each exercise before finishing.</p>}{completionError ? <p role="alert" className="mt-2 text-sm text-red-300">{completionError}</p> : null}</Card> : null}{timer ? <RestTimer timer={timer} onClear={() => setTimer(null)} /> : null}</div>;
}

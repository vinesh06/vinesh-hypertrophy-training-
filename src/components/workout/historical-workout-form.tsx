"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { createClient } from "@/lib/supabase/client";
import { historicalSubmissionFingerprint } from "@/lib/historical-workout-logic.mjs";
import { loadSlotAlternatives, loadV2RebuiltProgram, recordHistoricalTrainingSession, v2ProgrammeSelectionMessage } from "@/lib/training-rebuild-data";
import type { HistoricalTrainingSessionSubmission, HistoricalTrainingSetDraft, RebuiltTrainingSlot, TrainingAlternative, TrainingLoggingUnit } from "@/lib/training-rebuild-types";

type SetEditor = {
  id: string;
  setKind: "warmup" | "working";
  load: string;
  reps: string;
  rir: string;
  notes: string;
};

type ExerciseEditor = {
  roleKey: string;
  selectedOptionId: string;
  performed: boolean;
  alternatives: TrainingAlternative[];
  sets: SetEditor[];
};

type Retry = { requestId: string; fingerprint: string };

function uuid() {
  return globalThis.crypto?.randomUUID?.() || "";
}

function asNumber(value: string) {
  if (value.trim() === "") return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : Number.NaN;
}

function editorFromAlternatives(alternatives: TrainingAlternative[]): ExerciseEditor[] {
  const grouped = new Map<string, TrainingAlternative[]>();
  for (const alternative of alternatives) grouped.set(alternative.roleKey, [...(grouped.get(alternative.roleKey) || []), alternative]);
  return [...grouped.entries()].map(([roleKey, options]) => ({
    roleKey,
    alternatives: options,
    selectedOptionId: options.find((option) => option.isDefault)?.id || options[0]?.id || "",
    performed: false,
    sets: [],
  }));
}

function selectedOption(exercise: ExerciseEditor) {
  return exercise.alternatives.find((option) => option.id === exercise.selectedOptionId) || null;
}

function LoadInput({ option, value, onChange, disabled }: { option: TrainingAlternative; value: string; onChange: (value: string) => void; disabled: boolean }) {
  if (option.exercise.loggingUnit === "bodyweight") return <div className="rounded-lg border border-white/[0.08] bg-white/[0.035] px-3 py-2"><p className="text-[10px] font-bold tracking-wide text-zinc-500">LOAD</p><p className="mt-1 text-sm font-semibold text-zinc-200">Bodyweight</p></div>;
  const assistance = option.exercise.loggingUnit === "assistance_kg";
  return <label className="block text-[10px] font-bold tracking-wide text-zinc-500">{assistance ? "ASSISTANCE (KG)" : "LOAD (KG)"}<input aria-label={assistance ? "Assistance in kilograms" : "Load in kilograms"} value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} type="number" min="0" max={assistance ? 500 : 2000} step="0.25" inputMode="decimal" className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-base font-semibold text-white outline-none focus:border-lime-300/60 disabled:cursor-not-allowed disabled:opacity-60" /></label>;
}

function setDraft(set: SetEditor, unit: TrainingLoggingUnit): HistoricalTrainingSetDraft {
  const value = asNumber(set.load);
  return {
    set_kind: set.setKind,
    set_number: 0,
    load_kg: unit === "external_load_kg" ? value : null,
    assistance_kg: unit === "assistance_kg" ? value : null,
    reps: asNumber(set.reps) as number,
    rir_actual: asNumber(set.rir),
    notes: set.notes,
  };
}

export function HistoricalWorkoutForm({ malaysiaToday, latestHistoricalDate }: { malaysiaToday: string; latestHistoricalDate: string }) {
  const router = useRouter();
  const [slots, setSlots] = useState<RebuiltTrainingSlot[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState("");
  const [exercises, setExercises] = useState<ExerciseEditor[]>([]);
  const [date, setDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingExercises, setLoadingExercises] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<Retry | null>(null);

  const selectedSlot = slots.find((slot) => slot.id === selectedSlotId) || null;
  const performedCount = exercises.filter((exercise) => exercise.performed).length;

  const invalidateRetry = useCallback(() => {
    if (retry) setRetry(null);
  }, [retry]);

  const loadExercises = useCallback(async (slotId: string) => {
    setLoadingExercises(true); setError(null);
    const result = await loadSlotAlternatives(createClient(), slotId);
    setLoadingExercises(false);
    if (result.error) { setError(result.error.message); setExercises([]); return; }
    setExercises(editorFromAlternatives(result.data));
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const result = await loadV2RebuiltProgram(createClient());
      if (cancelled) return;
      if (result.error) { setError(result.error.message); setLoading(false); return; }
      if (result.data.kind !== "active") { setError(v2ProgrammeSelectionMessage(result.data)); setLoading(false); return; }
      setSlots(result.data.slots);
      const first = result.data.slots[0];
      if (first) {
        setSelectedSlotId(first.id);
        await loadExercises(first.id);
      }
      if (!cancelled) setLoading(false);
    }
    void load();
    return () => { cancelled = true; };
  }, [loadExercises]);

  function chooseSlot(slotId: string) {
    if (slotId === selectedSlotId) return;
    invalidateRetry(); setSelectedSlotId(slotId); setExercises([]); void loadExercises(slotId);
  }

  function updateExercise(roleKey: string, update: (current: ExerciseEditor) => ExerciseEditor) {
    invalidateRetry(); setExercises((current) => current.map((exercise) => exercise.roleKey === roleKey ? update(exercise) : exercise));
  }

  function addSet(roleKey: string, setKind: SetEditor["setKind"]) {
    updateExercise(roleKey, (exercise) => ({ ...exercise, sets: [...exercise.sets, { id: uuid() || `${roleKey}-${exercise.sets.length}`, setKind, load: "", reps: "", rir: setKind === "working" ? "" : "", notes: "" }] }));
  }

  function updateSet(roleKey: string, setId: string, update: (current: SetEditor) => SetEditor) {
    updateExercise(roleKey, (exercise) => ({ ...exercise, sets: exercise.sets.map((set) => set.id === setId ? update(set) : set) }));
  }

  function removeSet(roleKey: string, setId: string) {
    updateExercise(roleKey, (exercise) => ({ ...exercise, sets: exercise.sets.filter((set) => set.id !== setId) }));
  }

  const preparedSubmission = useMemo<HistoricalTrainingSessionSubmission | null>(() => {
    if (!selectedSlot || !date) return null;
    const exercisesPayload = exercises.filter((exercise) => exercise.performed).flatMap((exercise) => {
      const option = selectedOption(exercise);
      if (!option) return [];
      const kindNumbers = { warmup: 0, working: 0 };
      return [{
        trainingSlotExerciseId: option.id,
        loggingUnit: option.exercise.loggingUnit,
        sets: exercise.sets.map((set) => {
          kindNumbers[set.setKind] += 1;
          return { ...setDraft(set, option.exercise.loggingUnit), set_number: kindNumbers[set.setKind] };
        }),
      }];
    });
    return { trainingSlotId: selectedSlot.id, occurredOn: date, requestId: "", exercises: exercisesPayload };
  }, [date, exercises, selectedSlot]);

  async function submit() {
    if (!preparedSubmission) { setError("Choose a programme workout and a completed date before submitting."); return; }
    const fingerprint = historicalSubmissionFingerprint(preparedSubmission);
    if (retry && retry.fingerprint !== fingerprint) {
      setRetry(null);
      setError("The workout changed after the last attempt. Review it, then submit it as a new request.");
      return;
    }
    const requestId = retry?.requestId || uuid();
    if (!requestId) { setError("Your browser could not prepare a safe historical workout request. Please use a current browser and try again."); return; }
    const submission = { ...preparedSubmission, requestId };
    setSubmitting(true); setError(null);
    const result = await recordHistoricalTrainingSession(createClient(), submission, malaysiaToday);
    setSubmitting(false);
    if (result.error) {
      setRetry({ requestId, fingerprint });
      setError(result.error.message);
      return;
    }
    router.push(`/app/history/${result.data.id}`);
    router.refresh();
  }

  if (loading) return <LoadingState label="Loading your rebuilt programme…" />;
  if (error && !slots.length) return <EmptyState title="Historical workout unavailable" description={error} />;
  if (!slots.length) return <EmptyState title="No rebuilt programme yet" description="Initialize your rebuilt programme from Workout before recording a past workout." />;

  return <div className="mx-auto max-w-3xl space-y-5"><Card className="border-sky-300/15 bg-sky-300/[0.04]"><p className="text-[10px] font-bold tracking-[0.15em] text-sky-100">HISTORICAL WORKOUT</p><h1 className="mt-1 text-2xl font-semibold">Record a completed past session</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">Use this only for a workout you already completed. The date is stored as a Malaysia calendar date; today and future dates cannot be recorded here. Saving creates a completed rebuilt session and never changes legacy workout history.</p></Card>
    <Card><div className="grid gap-4 sm:grid-cols-2"><label className="block text-[10px] font-bold tracking-[0.14em] text-zinc-500">PROGRAMME WORKOUT<select aria-label="Programme workout" value={selectedSlotId} onChange={(event) => chooseSlot(event.target.value)} disabled={submitting} className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-lime-300/60">{slots.map((slot) => <option key={slot.id} value={slot.id}>{slot.name}</option>)}</select></label><label className="block text-[10px] font-bold tracking-[0.14em] text-zinc-500">COMPLETED DATE · MALAYSIA<input aria-label="Completed workout date" type="date" value={date} max={latestHistoricalDate} onChange={(event) => { invalidateRetry(); setDate(event.target.value); }} disabled={submitting} className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-lime-300/60" /></label></div><p className="mt-3 text-xs leading-5 text-zinc-500">Latest allowed date: {latestHistoricalDate}. The database verifies this again using Asia/Kuala_Lumpur.</p></Card>
    {loadingExercises ? <LoadingState label="Loading programme exercises…" /> : exercises.map((exercise) => {
      const option = selectedOption(exercise);
      if (!option) return null;
      return <Card key={exercise.roleKey} className={exercise.performed ? "border-lime-300/15" : ""}><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold tracking-[0.14em] text-zinc-500">{exercise.roleKey.replaceAll("-", " ").toUpperCase()}</p><h2 className="mt-1 text-lg font-semibold">{option.exercise.displayName}</h2><p className="mt-1 text-sm text-zinc-400">{option.targetSets} × {option.repMin}–{option.repMax} reps · target RIR {option.rirTarget}</p></div><label className="flex min-h-11 items-center gap-2 text-sm text-zinc-300"><input type="checkbox" checked={exercise.performed} disabled={submitting} onChange={(event) => updateExercise(exercise.roleKey, (current) => ({ ...current, performed: event.target.checked, sets: event.target.checked ? current.sets : [] }))} /> Performed</label></div>
        {exercise.alternatives.length > 1 ? <label className="mt-4 block text-[10px] font-bold tracking-[0.14em] text-zinc-500">ACTUAL EXERCISE<select aria-label={`Actual exercise for ${option.exercise.displayName}`} value={exercise.selectedOptionId} disabled={!exercise.performed || submitting} onChange={(event) => updateExercise(exercise.roleKey, (current) => ({ ...current, selectedOptionId: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-lime-300/60">{exercise.alternatives.map((alternative) => <option value={alternative.id} key={alternative.id}>{alternative.exercise.displayName}{alternative.isDefault ? " · default" : ""}</option>)}</select></label> : null}
        {exercise.performed ? <div className="mt-4 space-y-3">{exercise.sets.map((set) => <div className="rounded-xl border border-white/[0.08] bg-black/15 p-3" key={set.id}><div className="flex items-center justify-between gap-3"><p className="text-xs font-bold tracking-wide text-zinc-300">{set.setKind === "warmup" ? "WARM-UP" : "WORKING"} SET</p><Button type="button" variant="ghost" disabled={submitting} onClick={() => removeSet(exercise.roleKey, set.id)}>Remove</Button></div><div className="mt-3 grid grid-cols-3 gap-2"><LoadInput option={option} value={set.load} disabled={submitting} onChange={(value) => updateSet(exercise.roleKey, set.id, (current) => ({ ...current, load: value }))} /><label className="block text-[10px] font-bold tracking-wide text-zinc-500">REPS<input aria-label="Completed reps" disabled={submitting} type="number" min="1" max="200" step="1" inputMode="numeric" value={set.reps} onChange={(event) => updateSet(exercise.roleKey, set.id, (current) => ({ ...current, reps: event.target.value }))} className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-base font-semibold text-white outline-none focus:border-lime-300/60 disabled:cursor-not-allowed disabled:opacity-60" /></label><label className="block text-[10px] font-bold tracking-wide text-zinc-500">RIR<input aria-label="Completed RIR" disabled={submitting} type="number" min="0" max="10" step="0.5" inputMode="decimal" value={set.rir} onChange={(event) => updateSet(exercise.roleKey, set.id, (current) => ({ ...current, rir: event.target.value }))} className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-base font-semibold text-white outline-none focus:border-lime-300/60 disabled:cursor-not-allowed disabled:opacity-60" /></label></div><label className="mt-3 block text-[10px] font-bold tracking-wide text-zinc-500">NOTES <span className="font-normal normal-case">optional</span><input aria-label="Set notes" disabled={submitting} maxLength={400} value={set.notes} onChange={(event) => updateSet(exercise.roleKey, set.id, (current) => ({ ...current, notes: event.target.value }))} className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-sm text-white outline-none focus:border-lime-300/60 disabled:cursor-not-allowed disabled:opacity-60" /></label></div>)}<div className="grid gap-2 sm:grid-cols-2"><Button type="button" variant="secondary" disabled={submitting} onClick={() => addSet(exercise.roleKey, "warmup")}>Add warm-up set</Button><Button type="button" variant="secondary" disabled={submitting} onClick={() => addSet(exercise.roleKey, "working")}>Add working set</Button></div></div> : <p className="mt-4 text-sm text-zinc-500">Leave this unchecked if you did not perform this programme role.</p>}</Card>;
    })}
    <Card className="border-lime-300/15 bg-lime-300/[0.04]"><p className="text-sm text-zinc-300">{performedCount} performed exercise{performedCount === 1 ? "" : "s"} selected. Review the date and set details before saving. If a connection fails, this exact submission can be retried safely.</p>{error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}<Button className="mt-4 w-full" loading={submitting} disabled={loadingExercises || !date || performedCount === 0} onClick={submit}>Save completed historical workout</Button></Card>
  </div>;
}

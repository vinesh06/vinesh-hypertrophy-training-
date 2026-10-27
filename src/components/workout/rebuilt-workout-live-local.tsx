"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { createClient } from "@/lib/supabase/client";
import { resolveScheduledTrainingSlot } from "@/lib/training-rebuild-logic.mjs";
import { completeRebuiltSession, confirmRebuiltSessionSubstitution, loadPreviousPerformanceForTrainingSlot, loadRebuiltSession, loadV2RebuiltProgram, saveRebuiltSet, setRebuiltSessionExerciseSkipped, startOrResumeRebuiltSession, v2ProgrammeSelectionMessage } from "@/lib/training-rebuild-data";
import type { RebuiltPreviousPerformanceState, RebuiltTrainingSession, RebuiltTrainingSlot, TrainingSessionExercise, TrainingSetDraft, TrainingSetLog } from "@/lib/training-rebuild-types";
import { RebuiltWorkoutEngine } from "./rebuilt-workout-engine";

type LoadedSession = { session: RebuiltTrainingSession; exercises: TrainingSessionExercise[]; logs: TrainingSetLog[] };

export function RebuiltWorkoutExperience({
  scheduledDate,
  scheduledWeekday,
  scheduledWeekdayLabel,
}: {
  scheduledDate: string;
  scheduledWeekday: number;
  scheduledWeekdayLabel: string;
}) {
  const [selectedSlot, setSelectedSlot] = useState<RebuiltTrainingSlot | null>(null);
  const [loaded, setLoaded] = useState<LoadedSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsInitialization, setNeedsInitialization] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previous, setPrevious] = useState<Record<string, RebuiltPreviousPerformanceState[]>>({});

  const loadProgram = useCallback(async () => {
    setError(null);
    const client = createClient();
    const result = await loadV2RebuiltProgram(client);
    if (result.error) { setError(result.error.message); return; }
    if (result.data.kind !== "active") {
      setNeedsInitialization(result.data.kind === "not_installed");
      setSelectedSlot(null);
      if (result.data.kind !== "not_installed") setError(v2ProgrammeSelectionMessage(result.data));
      return;
    }
    setNeedsInitialization(false);
    setSelectedSlot(resolveScheduledTrainingSlot(result.data.slots, scheduledWeekday));
  }, [scheduledWeekday]);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      await loadProgram();
      if (!cancelled) setLoading(false);
    }
    void bootstrap();
    return () => { cancelled = true; };
  }, [loadProgram]);

  async function initializeProgram() {
    setInitializing(true);
    setError(null);
    const seeded = await createClient().rpc("install_vinesh_hypertrophy_v2_program");
    if (seeded.error) {
      setError("Your V2 programme could not be installed. It will not replace an existing active programme automatically.");
      setInitializing(false);
      return;
    }
    await loadProgram();
    setInitializing(false);
  }

  async function start() {
    if (!selectedSlot) return;
    setStarting(true); setError(null);
    const client = createClient();
    const started = await startOrResumeRebuiltSession(client, selectedSlot.id, scheduledDate);
    if (started.error) { setError(started.error.message); setStarting(false); return; }
    const session = await loadRebuiltSession(client, started.data.id);
    setStarting(false);
    if (session.error) { setError(session.error.message); return; }
    const previousResults = await Promise.all(session.data.exercises.map(async (exercise) => {
      const result = await loadPreviousPerformanceForTrainingSlot(client, session.data.session.trainingSlotId, exercise.exerciseId);
      const state: RebuiltPreviousPerformanceState = result.error
        ? { status: "unavailable", message: "Could not load history. Check the connection and reload this workout." }
        : result.data;
      return [exercise.exerciseId, [state] as RebuiltPreviousPerformanceState[]] as [string, RebuiltPreviousPerformanceState[]];
    }));
    setPrevious(Object.fromEntries(previousResults));
    setLoaded(session.data);
  }

  if (loading) return <LoadingState label="Loading rebuilt training…" />;
  if (!loaded && needsInitialization) return <div className="mx-auto max-w-3xl space-y-5"><Card className="border-sky-300/15 bg-sky-300/[0.04]"><p className="text-[10px] font-bold tracking-[0.15em] text-sky-100">V2 FIVE-DAY PROGRAMME</p><h1 className="mt-1 text-2xl font-semibold">Install your V2 training plan</h1><p className="mt-2 text-sm text-zinc-400">This deliberately installs the Monday, Tuesday, Thursday, Friday, and Saturday V2 programme once. It never overwrites an existing active programme or alters legacy history, bodyweight, or shared catalogues.</p><Button className="mt-4 w-full" loading={initializing} onClick={initializeProgram}>Install V2 five-day programme</Button>{error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}</Card></div>;
  if (error && !loaded) return <EmptyState title="Rebuilt training unavailable" description={error} />;
  if (!loaded && !selectedSlot) return <div className="mx-auto max-w-3xl space-y-5"><Card className="border-sky-300/15 bg-sky-300/[0.04]"><p className="text-[10px] font-bold tracking-[0.15em] text-sky-100">{scheduledWeekdayLabel.toUpperCase()}</p><h1 className="mt-1 text-2xl font-semibold">Rest day</h1><p className="mt-2 text-sm text-zinc-400">Your rebuilt programme has no scheduled training slot today. Training resumes on its next planned day.</p><Link href="/app/workout/history" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-sky-100 hover:text-sky-50">Record a completed past workout →</Link></Card></div>;
  if (!loaded) return <div className="mx-auto max-w-3xl space-y-5"><Card className="border-sky-300/15 bg-sky-300/[0.04]"><p className="text-[10px] font-bold tracking-[0.15em] text-sky-100">{scheduledWeekdayLabel.toUpperCase()} · PLANNED TRAINING</p><h1 className="mt-1 text-2xl font-semibold">{selectedSlot?.name}</h1><p className="mt-2 text-sm text-zinc-400">Exercise alternatives are selected inside this workout; they do not change today’s training slot.</p><Button className="mt-4 w-full" loading={starting} onClick={start} disabled={!selectedSlot}>Start or resume {selectedSlot?.name || "session"}</Button><Link href="/app/workout/history" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-sky-100 hover:text-sky-50">Record a completed past workout →</Link>{error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}</Card></div>;

  return <div className="space-y-5"><div className="mx-auto flex min-h-11 max-w-3xl flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold text-sky-100"><Link href={`/app/analyst?session=${loaded.session.id}`} className="hover:text-sky-50">Review targets & equipment alternatives →</Link><Link href="/app/workout/history" className="hover:text-sky-50">Record a completed past workout →</Link></div><RebuiltWorkoutEngine key={loaded.session.id} title={selectedSlot?.name || "Training"} exercises={loaded.exercises} initialLogs={loaded.logs} previousWorkingSets={previous} onSaveSet={async (exerciseId, draft: TrainingSetDraft) => { const result = await saveRebuiltSet(createClient(), exerciseId, draft); return result.error ? { success: false, message: result.error.message } : { success: true, saved: result.data }; }} onSetExerciseSkipped={async (exerciseId, isSkipped, reason) => { const result = await setRebuiltSessionExerciseSkipped(createClient(), exerciseId, isSkipped, reason); return result.error ? { success: false, message: result.error.message } : { success: true, ...result.data }; }} onSelectAlternative={async (exerciseId, alternative, confirmation) => { const client = createClient(); const result = await confirmRebuiltSessionSubstitution(client, exerciseId, alternative.id, confirmation); if (result.error) return { success: false, message: result.error.message }; const previousPerformance = await loadPreviousPerformanceForTrainingSlot(client, loaded.session.trainingSlotId, alternative.exercise.id); const state: RebuiltPreviousPerformanceState = previousPerformance.error ? { status: "unavailable", message: "Could not load history. Check the connection and reload this workout." } : previousPerformance.data; setPrevious((current) => ({ ...current, [alternative.exercise.id]: [state] })); return { success: true, selectionRevision: result.data.selectionRevision }; }} onCompleteSession={async () => { const result = await completeRebuiltSession(createClient(), loaded.session.id); return result.error ? { success: false, message: result.error.message } : { success: true }; }} /></div>;
}

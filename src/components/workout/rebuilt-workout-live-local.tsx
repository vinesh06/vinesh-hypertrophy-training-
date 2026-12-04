"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { createClient } from "@/lib/supabase/client";
import { recentHistoryOptions, resolveScheduledTrainingSlot } from "@/lib/training-rebuild-logic.mjs";
import { completeRebuiltSession, confirmRebuiltSessionSubstitution, loadRebuiltSession, loadRecentPerformancesForTrainingSlot, loadV2RebuiltProgram, loadV3RebuiltProgram, saveRebuiltSet, setRebuiltSessionExerciseSkipped, startOrResumeRebuiltSession, v2ProgrammeSelectionMessage, v3ProgrammeSelectionMessage } from "@/lib/training-rebuild-data";
import type { ProgrammeCycleRestart, RebuiltPreviousPerformanceState, RebuiltTrainingSession, RebuiltTrainingSlot, TrainingSessionExercise, TrainingSetDraft, TrainingSetLog } from "@/lib/training-rebuild-types";
import { RebuiltWorkoutEngine } from "./rebuilt-workout-engine";

type LoadedSession = { session: RebuiltTrainingSession; exercises: TrainingSessionExercise[]; logs: TrainingSetLog[] };
type ProgrammeContext = { kind: "v2" | "v3"; startDate: string; cycleRestart: ProgrammeCycleRestart | null };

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
  const [programmeContext, setProgrammeContext] = useState<ProgrammeContext | null>(null);

  const loadProgram = useCallback(async () => {
    setError(null);
    const client = createClient();
    // V2 is the long-established canonical check, so it is tried first with
    // no behaviour change for any V2 account. Only when V2 itself reports
    // "some other rebuilt programme is active" do we ask the equally
    // explicit, equally schedule-validated V3 selector whether that other
    // programme is V3 — this never introduces a generic, under-validated
    // "whichever programme is active" lookup; every programme this page
    // ever treats as current still passes its own full identity+schedule
    // check in loadV2RebuiltProgram or loadV3RebuiltProgram.
    const v2 = await loadV2RebuiltProgram(client);
    if (v2.error) { setError(v2.error.message); return; }

    if (v2.data.kind === "active") {
      setProgrammeContext({ kind: "v2", startDate: v2.data.program.startDate, cycleRestart: null });
      setNeedsInitialization(false);
      setSelectedSlot(resolveScheduledTrainingSlot(v2.data.slots, scheduledWeekday));
      return;
    }

    if (v2.data.kind === "other_active") {
      const v3 = await loadV3RebuiltProgram(client);
      if (v3.error) { setError(v3.error.message); return; }
      if (v3.data.kind === "active") {
        setProgrammeContext({ kind: "v3", startDate: v3.data.program.startDate, cycleRestart: v3.data.program.cycleRestart });
        setNeedsInitialization(false);
        setSelectedSlot(resolveScheduledTrainingSlot(v3.data.slots, scheduledWeekday));
        return;
      }
      setNeedsInitialization(false);
      setSelectedSlot(null);
      setProgrammeContext(null);
      setError(v3.data.kind === "not_installed" ? v2ProgrammeSelectionMessage(v2.data) : v3ProgrammeSelectionMessage(v3.data));
      return;
    }

    setNeedsInitialization(v2.data.kind === "not_installed");
    setSelectedSlot(null);
    setProgrammeContext(null);
    if (v2.data.kind !== "not_installed") setError(v2ProgrammeSelectionMessage(v2.data));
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
    // Fetches the last several completed sessions (not just the latest) so
    // progression rules that compare 2-3 sessions (a rebuild-then-reduce
    // after two sub-range sessions, or a three-session plateau) have what
    // they need. The deload-exclusion options are only populated when V3 is
    // the active programme — see recentHistoryOptions.
    const historyOptions = recentHistoryOptions(programmeContext);
    const previousResults = await Promise.all(session.data.exercises.map(async (exercise) => {
      const result = await loadRecentPerformancesForTrainingSlot(client, session.data.session.trainingSlotId, exercise.exerciseId, historyOptions);
      const states: RebuiltPreviousPerformanceState[] = result.error
        ? [{ status: "unavailable", message: "Could not load history. Check the connection and reload this workout." }]
        : result.data.length
          ? result.data.map((performance) => ({ status: "available" as const, performance }))
          : [{ status: "none" as const }];
      return [exercise.exerciseId, states] as [string, RebuiltPreviousPerformanceState[]];
    }));
    setPrevious(Object.fromEntries(previousResults));
    setLoaded(session.data);
  }

  if (loading) return <LoadingState label="Loading rebuilt training…" />;
  if (!loaded && needsInitialization) return <div className="mx-auto max-w-3xl space-y-5"><Card className="border-sky-300/15 bg-sky-300/[0.04]"><p className="text-[10px] font-bold tracking-[0.15em] text-sky-100">V2 FIVE-DAY PROGRAMME</p><h1 className="mt-1 text-2xl font-semibold">Install your V2 training plan</h1><p className="mt-2 text-sm text-zinc-400">This deliberately installs the Monday, Tuesday, Thursday, Friday, and Saturday V2 programme once. It never overwrites an existing active programme or alters legacy history, bodyweight, or shared catalogues.</p><Button className="mt-4 w-full" loading={initializing} onClick={initializeProgram}>Install V2 five-day programme</Button>{error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}</Card></div>;
  if (error && !loaded) return <EmptyState title="Rebuilt training unavailable" description={error} />;
  if (!loaded && !selectedSlot) return <div className="mx-auto max-w-3xl space-y-5"><Card className="border-sky-300/15 bg-sky-300/[0.04]"><p className="text-[10px] font-bold tracking-[0.15em] text-sky-100">{scheduledWeekdayLabel.toUpperCase()}</p><h1 className="mt-1 text-2xl font-semibold">Rest day</h1><p className="mt-2 text-sm text-zinc-400">Your rebuilt programme has no scheduled training slot today. Training resumes on its next planned day.</p><Link href="/app/workout/history" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-sky-100 hover:text-sky-50">Record a completed past workout →</Link></Card></div>;
  if (!loaded) return <div className="mx-auto max-w-3xl space-y-5"><Card className="border-sky-300/15 bg-sky-300/[0.04]"><p className="text-[10px] font-bold tracking-[0.15em] text-sky-100">{scheduledWeekdayLabel.toUpperCase()} · PLANNED TRAINING</p><h1 className="mt-1 text-2xl font-semibold">{selectedSlot?.name}</h1><p className="mt-2 text-sm text-zinc-400">Exercise alternatives are selected inside this workout; they do not change today’s training slot.</p><Button className="mt-4 w-full" loading={starting} onClick={start} disabled={!selectedSlot}>Start or resume {selectedSlot?.name || "session"}</Button><Link href="/app/workout/history" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-sky-100 hover:text-sky-50">Record a completed past workout →</Link>{error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}</Card></div>;

  return <div className="space-y-5"><div className="mx-auto flex min-h-11 max-w-3xl flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold text-sky-100"><Link href={`/app/analyst?session=${loaded.session.id}`} className="hover:text-sky-50">Review targets & equipment alternatives →</Link><Link href="/app/workout/history" className="hover:text-sky-50">Record a completed past workout →</Link></div><RebuiltWorkoutEngine key={loaded.session.id} title={selectedSlot?.name || "Training"} exercises={loaded.exercises} initialLogs={loaded.logs} previousWorkingSets={previous} onSaveSet={async (exerciseId, draft: TrainingSetDraft) => { const result = await saveRebuiltSet(createClient(), exerciseId, draft); return result.error ? { success: false, message: result.error.message } : { success: true, saved: result.data }; }} onSetExerciseSkipped={async (exerciseId, isSkipped, reason) => { const result = await setRebuiltSessionExerciseSkipped(createClient(), exerciseId, isSkipped, reason); return result.error ? { success: false, message: result.error.message } : { success: true, ...result.data }; }} onSelectAlternative={async (exerciseId, alternative, confirmation) => { const client = createClient(); const result = await confirmRebuiltSessionSubstitution(client, exerciseId, alternative.id, confirmation); if (result.error) return { success: false, message: result.error.message }; const recent = await loadRecentPerformancesForTrainingSlot(client, loaded.session.trainingSlotId, alternative.exercise.id, recentHistoryOptions(programmeContext)); const states: RebuiltPreviousPerformanceState[] = recent.error ? [{ status: "unavailable", message: "Could not load history. Check the connection and reload this workout." }] : recent.data.length ? recent.data.map((performance) => ({ status: "available" as const, performance })) : [{ status: "none" as const }]; setPrevious((current) => ({ ...current, [alternative.exercise.id]: states })); return { success: true, selectionRevision: result.data.selectionRevision }; }} onCompleteSession={async () => { const result = await completeRebuiltSession(createClient(), loaded.session.id); return result.error ? { success: false, message: result.error.message } : { success: true }; }} /></div>;
}

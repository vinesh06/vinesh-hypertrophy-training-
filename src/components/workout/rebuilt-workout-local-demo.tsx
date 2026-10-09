"use client";

import { useSyncExternalStore } from "react";
import { RebuiltTrainingOverview } from "@/components/analytics/rebuilt-training-overview";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { TrainingAlternative, TrainingSessionExercise, TrainingSetLog } from "@/lib/training-rebuild-types";
import { RebuiltWorkoutEngine } from "./rebuilt-workout-engine";

const storageKey = "vinesh-rebuilt-workout-local-demo-v1";
const storageEvent = "vinesh-rebuilt-workout-local-demo-change";
const programmeDays = ["Monday · Upper A", "Tuesday · Lower A + Abs", "Thursday · Upper B", "Saturday · Lower B + Arms + Forearms"];

const alternatives: TrainingAlternative[] = [
  { id: "incline-barbell", roleKey: "incline-press", isDefault: true, exercise: { id: "barbell-incline-press", displayName: "Barbell Incline Press", description: null, loggingUnit: "external_load_kg", equipment: ["barbell"] } },
  { id: "incline-dumbbell", roleKey: "incline-press", isDefault: false, exercise: { id: "dumbbell-incline-press", displayName: "Dumbbell Incline Press", description: null, loggingUnit: "external_load_kg", equipment: ["dumbbells"] } },
  { id: "pull-up", roleKey: "vertical-pull", isDefault: true, exercise: { id: "pull-up", displayName: "Pull-Up", description: null, loggingUnit: "bodyweight", equipment: ["pull-up bar"] } },
  { id: "assisted-pull-up", roleKey: "vertical-pull", isDefault: false, exercise: { id: "assisted-pull-up", displayName: "Assisted Pull-Up", description: null, loggingUnit: "assistance_kg", equipment: ["assisted pull-up machine"] } },
];

const initialExercises: TrainingSessionExercise[] = [
  { id: "demo-press", orderIndex: 1, roleKey: "incline-press", exerciseId: "barbell-incline-press", exerciseNameSnapshot: "Barbell Incline Press", loggingUnit: "external_load_kg", targetSets: 3, repMin: 6, repMax: 10, rirTarget: 2, restSeconds: 120, progressionIncrementKg: 2.5, alternatives: alternatives.filter((option) => option.roleKey === "incline-press") },
  { id: "demo-pull", orderIndex: 2, roleKey: "vertical-pull", exerciseId: "pull-up", exerciseNameSnapshot: "Pull-Up", loggingUnit: "bodyweight", targetSets: 3, repMin: 6, repMax: 10, rirTarget: 2, restSeconds: 120, progressionIncrementKg: null, alternatives: alternatives.filter((option) => option.roleKey === "vertical-pull") },
];

type DemoState = { started: boolean; completed: boolean; exercises: TrainingSessionExercise[]; logs: TrainingSetLog[] };
const initialState = (): DemoState => ({ started: false, completed: false, exercises: initialExercises, logs: [] });

export function RebuiltWorkoutLocalDemo() {
  const serializedState = useSyncExternalStore(
    (notify) => {
      window.addEventListener("storage", notify);
      window.addEventListener(storageEvent, notify);
      return () => {
        window.removeEventListener("storage", notify);
        window.removeEventListener(storageEvent, notify);
      };
    },
    () => window.sessionStorage.getItem(storageKey),
    () => null,
  );
  let state = initialState();
  if (serializedState) {
    try {
      state = JSON.parse(serializedState) as DemoState;
    } catch {
      window.sessionStorage.removeItem(storageKey);
    }
  }

  function updateState(update: (current: DemoState) => DemoState) {
    const next = update(state);
    window.sessionStorage.setItem(storageKey, JSON.stringify(next));
    window.dispatchEvent(new Event(storageEvent));
  }

  function reset() {
    window.sessionStorage.removeItem(storageKey);
    window.dispatchEvent(new Event(storageEvent));
  }

  if (!state.started) return <div className="mx-auto max-w-3xl space-y-5"><Card className="border-sky-300/15 bg-sky-300/[0.04]"><p className="text-[10px] font-bold tracking-[0.15em] text-sky-100">LOCAL-ONLY FIXTURE</p><h1 className="mt-1 text-2xl font-semibold text-white">Rebuilt four-day workout flow</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">This browser-session demo uses no Supabase connection and writes no production data. It validates the client flow for actual exercise selection, warm-ups, working sets, rest timing, completion, and reload continuity.</p><Button className="mt-5 w-full sm:w-auto" onClick={() => updateState((current) => ({ ...current, started: true }))}>Start local demo session</Button></Card><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">FOUR-DAY PROGRAMME FIXTURE</p><ul className="mt-3 grid gap-2 sm:grid-cols-2">{programmeDays.map((day) => <li key={day} className="rounded-xl bg-black/20 px-3 py-2 text-sm text-zinc-300">{day}</li>)}</ul><p className="mt-3 text-xs text-zinc-500">The interactive session below validates Upper A alternatives and set logging; the canonical seed covers all four days.</p></Card></div>;

  return <div className="space-y-5"><Card className="flex flex-wrap items-center justify-between gap-3 border-sky-300/15 bg-sky-300/[0.04]"><p className="text-sm text-sky-50">Local browser fixture only — reload to verify session-storage recovery.</p><Button variant="ghost" onClick={reset}>Reset local demo</Button></Card><RebuiltWorkoutEngine title="Upper A · local validation" exercises={state.exercises} initialLogs={state.logs} previousWorkingSets={{}} onSaveSet={async (sessionExerciseId, draft) => ({ success: true, saved: { ...draft, id: `${sessionExerciseId}-${draft.set_kind}-${draft.set_number}`, sessionExerciseId } })} onSetSaved={(saved) => updateState((current) => ({ ...current, logs: [...current.logs.filter((log) => !(log.sessionExerciseId === saved.sessionExerciseId && log.set_kind === saved.set_kind && log.set_number === saved.set_number)), saved] }))} onSelectAlternative={async () => ({ success: true })} onAlternativeSelected={(sessionExerciseId, alternative) => updateState((current) => ({ ...current, exercises: current.exercises.map((exercise) => exercise.id === sessionExerciseId ? { ...exercise, exerciseId: alternative.exercise.id, exerciseNameSnapshot: alternative.exercise.displayName, loggingUnit: alternative.exercise.loggingUnit } : exercise) }))} onCompleteSession={async () => ({ success: true })} onSessionCompleted={() => updateState((current) => ({ ...current, completed: true }))} />{state.completed ? <><Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">LOCAL HISTORY PREVIEW</p><p className="mt-2 text-sm text-zinc-400">These browser-session fixtures only validate that history displays the actual exercise selected for each programme role.</p><ul className="mt-3 space-y-2">{state.exercises.map((exercise) => <li key={exercise.id} className="rounded-xl bg-black/20 px-3 py-2 text-sm text-zinc-200">{exercise.exerciseNameSnapshot} · {state.logs.filter((log) => log.sessionExerciseId === exercise.id && log.set_kind === "working").length} working sets</li>)}</ul></Card><RebuiltTrainingOverview data={{ bodyweight: { currentKg: null, previousKg: null }, consistency: { completed: 1, planned: 1 }, personalRecords: [], muscles: [] }} /></> : null}</div>;
}

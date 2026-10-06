"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IntensityBadge } from "./intensity-badge";
import { PreviousPerformance } from "./previous-performance";
import { ProgressionRecommendation } from "./progression-recommendation";
import {
  getNextWorkoutRecommendation,
  getProgressionStatus,
  targetRir,
} from "@/lib/training-intelligence";
import type {
  LoggedSet,
  PreviousSet,
  SaveResult,
  WorkoutExercise,
} from "./types";

function restText(seconds: number) {
  if (seconds % 60 === 0) return seconds / 60 + " min rest";
  return Math.floor(seconds / 60) + "m " + (seconds % 60) + "s rest";
}
function SetRow({
  exercise,
  setNumber,
  completed,
  previous,
  recommendedWeight,
  isCurrent,
  disabled,
  onComplete,
}: {
  exercise: WorkoutExercise;
  setNumber: number;
  completed?: LoggedSet;
  previous?: PreviousSet;
  recommendedWeight: number | null;
  isCurrent: boolean;
  disabled: boolean;
  onComplete: (value: {
    weight: number;
    reps: number;
    rir: number | null;
  }) => Promise<SaveResult>;
}) {
  const fallbackWeight =
    completed?.weight ??
    recommendedWeight ??
    previous?.weight ??
    exercise.default_working_weight;
  const fallbackRir =
    completed?.rir_actual ??
    previous?.rir_actual ??
    targetRir(exercise.rir_target, setNumber, exercise.target_sets);
  const [weight, setWeight] = useState(
    fallbackWeight === null || fallbackWeight === undefined
      ? ""
      : String(fallbackWeight),
  );
  const [reps, setReps] = useState(
    completed?.reps
      ? String(completed.reps)
      : previous?.reps
        ? String(previous.reps)
        : "",
  );
  const [rir, setRir] = useState(
    fallbackRir === null ? "" : String(fallbackRir),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  if (completed && !editing)
    return (
      <div className="mt-3 flex min-h-14 items-center justify-between gap-3 rounded-xl border border-lime-300/15 bg-lime-300/[0.07] px-3">
        <div>
          <p className="text-xs font-bold text-lime-200">
            ✓ SET {setNumber} COMPLETE
          </p>
          <p className="mt-1 text-sm text-zinc-200">
            {completed.weight} kg × {completed.reps}
            {completed.rir_actual !== null
              ? " · " + completed.rir_actual + " RIR"
              : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="min-h-11 rounded-lg px-2 text-xs font-semibold text-lime-200 hover:bg-lime-300/10"
        >
          Edit
        </button>
      </div>
    );
  async function save() {
    const weightValue = Number(weight);
    const repsValue = Number(reps);
    const rirValue = rir === "" ? null : Number(rir);
    if (
      !Number.isFinite(weightValue) ||
      weightValue < 0 ||
      !Number.isInteger(repsValue) ||
      repsValue < 0 ||
      (rirValue !== null &&
        (!Number.isFinite(rirValue) || rirValue < 0 || rirValue > 10))
    ) {
      setError("Enter valid weight, reps, and RIR.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await onComplete({
      weight: weightValue,
      reps: repsValue,
      rir: rirValue,
    });
    setSaving(false);
    if (!result.success)
      setError(
        result.message ||
          "Set could not be saved. Your entries are still here.",
      );
    else setEditing(false);
  }
  return (
    <div
      className={
        "mt-3 rounded-xl border p-3 transition-colors " +
        (isCurrent
          ? "border-lime-300/35 bg-lime-300/[0.045] shadow-[0_0_0_1px_rgba(190,242,100,0.04)]"
          : "border-white/[0.08] bg-black/15")
      }
    >
      <div className="mb-3 flex items-center justify-between">
        <p
          className={
            "text-xs font-bold tracking-wide " +
            (isCurrent ? "text-lime-200" : "text-zinc-300")
          }
        >
          {editing ? "EDIT SET " : isCurrent ? "CURRENT SET " : "SET "}
          {setNumber}
        </p>
        {targetRir(exercise.rir_target, setNumber, exercise.target_sets) !==
        null ? (
          <span className="text-xs text-zinc-500">
            Target{" "}
            {targetRir(exercise.rir_target, setNumber, exercise.target_sets)}{" "}
            RIR
          </span>
        ) : null}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="text-[10px] font-bold tracking-wide text-zinc-500">
          WEIGHT
          <input
            aria-label={"Set " + setNumber + " weight"}
            value={weight}
            onChange={(event) => setWeight(event.target.value)}
            type="number"
            min="0"
            max="1999.99"
            step="0.25"
            inputMode="decimal"
            enterKeyHint="next"
            className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-base font-semibold text-white outline-none focus:border-lime-300/60"
          />
        </label>
        <label className="text-[10px] font-bold tracking-wide text-zinc-500">
          REPS
          <input
            aria-label={"Set " + setNumber + " reps"}
            value={reps}
            onChange={(event) => setReps(event.target.value)}
            type="number"
            min="0"
            max="200"
            step="1"
            inputMode="numeric"
            enterKeyHint="next"
            className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-base font-semibold text-white outline-none focus:border-lime-300/60"
          />
        </label>
        <label className="text-[10px] font-bold tracking-wide text-zinc-500">
          RIR
          <input
            aria-label={"Set " + setNumber + " RIR"}
            value={rir}
            onChange={(event) => setRir(event.target.value)}
            type="number"
            min="0"
            max="10"
            step="0.5"
            inputMode="decimal"
            enterKeyHint="done"
            className="mt-1 h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 text-base font-semibold text-white outline-none focus:border-lime-300/60"
          />
        </label>
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-xs text-red-300">
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <Button
          disabled={disabled}
          loading={saving}
          onClick={save}
          className="flex-1"
        >
          {editing ? "Save changes" : "✓ Complete Set"}
        </Button>
        {editing ? (
          <Button
            variant="ghost"
            type="button"
            onClick={() => setEditing(false)}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function WorkoutExerciseCard({
  exercise,
  loggedSets,
  previousSets,
  sessionActive,
  onSaveSet,
}: {
  exercise: WorkoutExercise;
  loggedSets: LoggedSet[];
  previousSets?: PreviousSet[];
  sessionActive: boolean;
  onSaveSet: (
    exerciseId: string,
    setNumber: number,
    value: { weight: number; reps: number; rir: number | null },
  ) => Promise<SaveResult>;
}) {
  const completed = [...loggedSets].sort((a, b) => a.set_number - b.set_number);
  const nextSetNumber = Array.from(
    { length: exercise.target_sets },
    (_, index) => index + 1,
  ).find(
    (setNumber) =>
      !completed.some((set) => set.set_number === setNumber),
  );
  const highestWeight = Math.max(...completed.map((set) => set.weight), 0);
  const progression = getProgressionStatus({
    current: completed,
    previous: previousSets,
    targetSets: exercise.target_sets,
    repMin: exercise.rep_min,
    repMax: exercise.rep_max,
    rirTarget: exercise.rir_target,
  });
  const recommendation = getNextWorkoutRecommendation({
    previous: previousSets,
    targetSets: exercise.target_sets,
    repMin: exercise.rep_min,
    repMax: exercise.rep_max,
    rirTarget: exercise.rir_target,
    progressionIncrement: exercise.progression_increment,
    defaultWorkingWeight: exercise.default_working_weight,
  });
  return (
    <Card className="scroll-mt-6 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[0.16em] text-zinc-500">
            EXERCISE {exercise.order_index}
          </p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-white">
            {exercise.exercises?.name || "Missing exercise"}
          </h2>
        </div>
        <Badge
          className={
            completed.length >= exercise.target_sets
              ? ""
              : "border-white/10 bg-white/[0.05] text-zinc-400"
          }
        >
          {completed.length}/{exercise.target_sets} SETS
        </Badge>
      </div>
      <p className="mt-2 text-sm text-zinc-400">
        <span className="font-medium text-zinc-300">TARGET</span> ·{" "}
        {exercise.target_sets} × {exercise.rep_min}–{exercise.rep_max} reps
        {exercise.rir_target ? " · RIR " + exercise.rir_target : ""} ·{" "}
        {restText(exercise.rest_seconds)}
      </p>
      {exercise.superset_group ? (
        <p className="mt-2 text-xs text-orange-200">
          SUPERSET {exercise.superset_group}
        </p>
      ) : null}
      {exercise.intensity_technique ? (
        <IntensityBadge
          technique={exercise.intensity_technique}
          note={exercise.intensity_note}
        />
      ) : null}
      <PreviousPerformance sets={previousSets} />
      <div className="mt-4 rounded-xl border border-sky-300/15 bg-sky-300/[0.05] p-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[0.14em] text-sky-100">
              TODAY&apos;S TARGET
            </p>
            <p className="mt-1 text-lg font-semibold tracking-tight text-white">
              {recommendation.weight !== null
                ? `${recommendation.weight.toFixed(2).replace(/\.00$/, "")} kg`
                : "Choose a controlled load"}
            </p>
          </div>
          <span className="rounded-full border border-sky-200/10 bg-sky-200/[0.06] px-2 py-1 text-[10px] font-bold text-sky-100">
            {recommendation.label.toUpperCase()}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-zinc-300">
          <span className="rounded-md bg-black/20 px-2 py-1">
            {exercise.rep_min}–{exercise.rep_max} reps
          </span>
          {exercise.rir_target ? (
            <span className="rounded-md bg-black/20 px-2 py-1">
              RIR {exercise.rir_target}
            </span>
          ) : null}
        </div>
        <p className="mt-2 text-xs leading-5 text-zinc-400">
          {recommendation.detail}
        </p>
      </div>
      {Array.from({ length: exercise.target_sets }, (_, index) => {
        const setNumber = index + 1;
        return (
          <SetRow
            key={setNumber}
            exercise={exercise}
            setNumber={setNumber}
            completed={completed.find((set) => set.set_number === setNumber)}
            previous={previousSets?.find((set) => set.set_number === setNumber)}
            recommendedWeight={
              recommendation.label === "Keep load"
                ? null
                : recommendation.weight
            }
            isCurrent={nextSetNumber === setNumber}
            disabled={!sessionActive}
            onComplete={(value) => onSaveSet(exercise.id, setNumber, value)}
          />
        );
      })}
      {completed.length ? (
        progression.label === "Ready to progress" ? (
          <ProgressionRecommendation
            weight={highestWeight}
            increment={exercise.progression_increment}
            reason={progression.detail}
          />
        ) : (
          <div
            className={
              "mt-4 rounded-xl border px-3 py-2 text-sm " +
              (progression.tone === "caution"
                ? "border-orange-300/15 bg-orange-300/[0.05] text-orange-100"
                : "border-white/[0.08] bg-black/15 text-zinc-300")
            }
          >
            <p className="text-xs font-bold tracking-wide">
              {progression.label.toUpperCase()}
            </p>
            <p className="mt-1 text-xs leading-5 text-zinc-400">
              {progression.detail}
            </p>
          </div>
        )
      ) : null}
    </Card>
  );
}

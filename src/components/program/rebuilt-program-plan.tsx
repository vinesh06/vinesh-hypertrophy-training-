import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { buildRebuiltTrainingWeek } from "@/lib/training-rebuild-logic.mjs";
import type {
  RebuiltTrainingProgram,
  RebuiltTrainingSlot,
  TrainingAlternative,
} from "@/lib/training-rebuild-types";

type SlotPlan = {
  slot: RebuiltTrainingSlot;
  alternatives: TrainingAlternative[];
};

function restText(minimum: number | null, maximum: number | null) {
  if (minimum === null || maximum === null) return "Rest not separately specified";
  const format = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return remainder ? `${minutes ? `${minutes} min ` : ""}${remainder} sec` : `${minutes} min`;
  };
  return minimum === maximum ? `${format(minimum)} rest` : `${format(minimum)}–${format(maximum)} rest`;
}

function setInstruction(set: TrainingAlternative["workingSetPrescriptions"][number]) {
  if (set.technicalFailure) return "Maximum clean reps to technical failure";
  const reps = set.repMin === set.repMax ? String(set.repMin) : `${set.repMin}–${set.repMax}`;
  const rir = set.rirMin === set.rirMax ? `${set.rirMin} RIR` : `${set.rirMin}–${set.rirMax} RIR`;
  return `${reps} reps · ${rir} · ${restText(set.restMinSeconds, set.restMaxSeconds)}`;
}

function slotExerciseGroups(alternatives: TrainingAlternative[]) {
  const groups = new Map<string, TrainingAlternative[]>();
  for (const alternative of alternatives) {
    groups.set(alternative.roleKey, [...(groups.get(alternative.roleKey) || []), alternative]);
  }
  return Array.from(groups.values()).sort(
    (left, right) => left[0].orderIndex - right[0].orderIndex,
  );
}

export function RebuiltProgramEmptyState() {
  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <PageHeader
        eyebrow="FULL PROGRAM"
        title="Your rebuilt training plan"
        description="Your active rebuilt programme is shown here once it has been deliberately installed."
      />
      <EmptyState
        title="No rebuilt programme yet"
        description="Open Workout to initialize your programme, then return here to view its complete weekly structure."
      />
      <div className="flex justify-center">
        <Link
          href="/app/workout"
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-lime-300 px-4 text-sm font-semibold text-zinc-950 transition-colors hover:bg-lime-200"
        >
          Open Workout
        </Link>
      </div>
    </div>
  );
}

export function RebuiltProgramPlan({
  program,
  slotPlans,
}: {
  program: RebuiltTrainingProgram;
  slotPlans: SlotPlan[];
}) {
  const plansBySlotId = new Map(slotPlans.map((plan) => [plan.slot.id, plan]));
  const week = buildRebuiltTrainingWeek(slotPlans.map((plan) => plan.slot));

  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <PageHeader
        eyebrow="FULL PROGRAM"
        title="The complete training week."
        description={`${program.name} · ${slotPlans.length} planned training days · View-only reference for every scheduled day.`}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {week.map(({ weekday, label, slot }) => {
          const plan = slot ? plansBySlotId.get(slot.id) : null;
          const exerciseGroups = plan ? slotExerciseGroups(plan.alternatives) : [];
          const isRest = !slot;
          return (
            <Card
              key={weekday}
              className={isRest ? "border-white/[0.07] bg-black/10" : "border-sky-300/15"}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold tracking-[0.15em] text-zinc-500">
                    {label.toUpperCase()}
                  </p>
                  <h2 className="mt-1 text-lg font-semibold tracking-tight">
                    {isRest ? `${label} — Rest` : `${label} — ${slot.name}`}
                  </h2>
                  {slot?.trainingIntent ? (
                    <p className="mt-1 text-sm text-zinc-500">{slot.trainingIntent}</p>
                  ) : null}
                </div>
                <Badge className={isRest ? "border-white/[0.08] bg-white/[0.04] text-zinc-500" : "border-sky-300/15 bg-sky-300/10 text-sky-100"}>
                  {isRest ? "REST" : `${exerciseGroups.length} EXERCISES`}
                </Badge>
              </div>
              {isRest ? (
                <p className="mt-4 text-sm leading-6 text-zinc-500">
                  No programmed lifting. Recovery supports the work you do on training days.
                </p>
              ) : exerciseGroups.length ? (
                <ol className="mt-5 space-y-3">
                  {exerciseGroups.map((alternatives, index) => {
                    const prescribed = alternatives.find((item) => item.isDefault) || alternatives[0];
                    const otherNames = alternatives
                      .filter((item) => item.id !== prescribed.id)
                      .map((item) => item.exercise.displayName);
                    const progression = prescribed.progressionIncrementKg === null
                      ? "Progression is performance-led"
                      : `Progress +${prescribed.progressionIncrementKg.toFixed(1)} kg when the target is achieved`;
                    return (
                      <li key={prescribed.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
                        <p className="text-xs text-zinc-500">{index + 1}. Prescribed exercise</p>
                        <h3 className="mt-0.5 font-medium text-zinc-100">{prescribed.prescriptionLabel || prescribed.exercise.displayName}</h3>
                        {prescribed.executionCue ? <p className="mt-2 text-xs leading-5 text-lime-100/90">Cue: {prescribed.executionCue}</p> : null}
                        {prescribed.workingSetPrescriptions.length ? <ol className="mt-2 space-y-1 text-sm text-zinc-300">{prescribed.workingSetPrescriptions.map((set) => <li key={set.setNumber}>Set {set.setNumber}: {setInstruction(set)}{set.loadInstruction ? ` · ${set.loadInstruction}` : ""}{set.techniqueInstruction ? ` · ${set.techniqueInstruction}` : ""}</li>)}</ol> : <p className="mt-2 text-sm text-zinc-300">{prescribed.targetSets} × {prescribed.repMin}–{prescribed.repMax} reps · RIR {prescribed.rirTarget} · {restText(prescribed.restSeconds, prescribed.restSeconds)}</p>}
                        <p className="mt-1 text-xs leading-5 text-zinc-500">{progression}</p>
                        {otherNames.length ? (
                          <p className="mt-2 text-xs leading-5 text-sky-100/80">
                            Alternatives: {otherNames.join(" · ")}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="mt-4 text-sm leading-6 text-zinc-500">
                  This scheduled training slot has no exercises configured yet.
                </p>
              )}
            </Card>
          );
        })}
      </div>
      {program.programmeGuidance.length ? <Card><p className="text-[10px] font-bold tracking-[0.15em] text-zinc-500">PROGRAMME EXECUTION</p><ul className="mt-3 space-y-2 text-sm leading-6 text-zinc-300">{program.programmeGuidance.map((item) => <li key={item}>• {item}</li>)}</ul></Card> : null}
    </div>
  );
}

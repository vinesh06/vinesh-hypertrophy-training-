import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { AnalystEvidence, AnalystTarget } from "@/lib/training-analyst-context";

function targetText(target: AnalystTarget["targets"][number], loggingUnit: string) {
  const load = loggingUnit === "bodyweight" ? "Bodyweight" : loggingUnit === "assistance_kg" ? `${target.assistanceKg} kg assistance` : `${target.loadKg} kg`;
  const prescription = target.technicalFailure
    ? "technical failure"
    : `${target.repMin === target.repMax ? target.repMin : `${target.repMin}–${target.repMax}`} reps · ${target.rirMin === target.rirMax ? target.rirMin : `${target.rirMin}–${target.rirMax}`} RIR`;
  return `${load} × ${target.reps} · target ${prescription}`;
}

export function AnalystEvidenceView({ evidence }: { evidence: AnalystEvidence }) {
  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-xs font-bold tracking-[0.14em] text-lime-200">THIS WEEK</p><h2 className="mt-1 text-lg font-semibold">{evidence.program?.name || "No active programme"}</h2></div>
          <Badge>{evidence.week.completed} COMPLETED</Badge>
        </div>
        <p className="mt-2 text-sm text-zinc-400">{evidence.week.from} – {evidence.week.to} · {evidence.week.timeZone}</p>
        <p className="mt-1 text-sm text-zinc-500">{evidence.week.planned} planned sessions · {evidence.source === "rebuilt" ? "Rebuilt" : "Legacy"} training evidence</p>
        {evidence.bodyweight ? <p className="mt-3 text-sm text-zinc-300">Latest bodyweight: <span className="font-semibold text-white">{evidence.bodyweight.current.toFixed(1)} kg</span>{evidence.bodyweight.previous !== null ? ` · ${(evidence.bodyweight.current - evidence.bodyweight.previous).toFixed(1)} kg from previous entry` : " · One entry does not establish a trend"}</p> : null}
        {!evidence.program ? <Link href="/app/workout" className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-lime-200">Open Workout to initialize your programme →</Link> : null}
      </Card>
      <section className="space-y-3">
        <div><h2 className="text-lg font-semibold">Next-session targets</h2><p className="mt-1 text-sm text-zinc-500">Calculated from completed working sets for the exact exercise. These are recommendations; your working weights are unchanged.</p></div>
        {evidence.targets.length ? <div className="grid gap-3 sm:grid-cols-2">{evidence.targets.map((target, index) => (
          <Card key={`${target.exerciseId}-${index}`} className="min-w-0 p-4">
            <p className="text-[10px] font-bold tracking-wide text-zinc-500">{target.slotName.toUpperCase()}</p>
            <h3 className="mt-1 break-words font-semibold">{target.exerciseName}</h3>
            <p className="mt-2 text-xs font-bold tracking-wide text-lime-200">{target.decision.replaceAll("_", " ").toUpperCase()} · {target.perSetTargets ? "PER-SET RIR" : `${target.rirTarget} RIR`}</p>
            {target.targets.length ? <ol className="mt-3 space-y-1.5">{target.targets.map((set) => <li key={set.setNumber} className="flex flex-wrap justify-between gap-2 rounded-lg bg-black/20 px-3 py-2 text-sm"><span className="text-zinc-500">Set {set.setNumber}</span><span className="font-medium">{targetText(set, target.loggingUnit)}</span></li>)}</ol> : null}
            <p className="mt-3 text-sm leading-6 text-zinc-300">{target.evidence}</p>
            <p className="mt-2 text-xs leading-5 text-zinc-500">{target.uncertainty}</p>
          </Card>
        ))}</div> : <Card><p className="text-sm leading-6 text-zinc-500">No rebuilt exercise targets are available. Log completed working sets to establish an exercise-specific baseline.</p></Card>}
      </section>
      {evidence.substitutions.length ? <section className="space-y-3"><h2 className="text-lg font-semibold">Equipment alternatives</h2><p className="text-sm text-zinc-500">Suggestions for the same programme role. Each alternative uses its own performance history. Nothing is saved from this view.</p>{evidence.substitutions.map((item, index) => <Card key={`${item.roleKey}-${index}`} className="p-4"><h3 className="font-semibold">Instead of {item.exerciseName}</h3>{item.clarification ? <p className="mt-2 text-sm text-zinc-500">{item.clarification}</p> : null}<ul className="mt-3 space-y-3">{item.candidates.map((candidate, candidateIndex) => <li key={candidate.id} className="rounded-xl border border-white/[0.07] p-3"><p className="font-medium text-sky-100">{candidateIndex === 0 ? "First option: " : "Also permitted: "}{candidate.exerciseName}</p><p className="mt-1 text-sm text-zinc-300">{candidate.coaching.perSetTargets ? "Per-set V2 reps and RIR; own-history targets below when available." : `${candidate.targetSets} × ${candidate.repMin}–${candidate.repMax} · ${candidate.coaching.rirTarget} RIR`}</p><p className="mt-1 text-xs text-zinc-500">Requires {candidate.equipment.join(", ") || "equipment confirmation"}</p><p className="mt-2 text-xs leading-5 text-zinc-400">{candidate.coaching.evidence} {candidate.coaching.uncertainty}</p>{candidate.coaching.targets.length ? <p className="mt-2 text-xs text-zinc-300">Own-history targets: {candidate.coaching.targets.map((set) => targetText(set, candidate.coaching.loggingUnit)).join(" · ")}</p> : null}</li>)}</ul></Card>)}</section> : null}
      {evidence.muscles.length ? <Card><h2 className="font-semibold">Weekly muscle contribution</h2><p className="mt-1 text-xs leading-5 text-zinc-500">Completed working-set sample. Direct work and estimated secondary credit are shown separately.</p><dl className="mt-3 space-y-2">{evidence.muscles.map((muscle) => <div key={muscle.muscle} className="flex flex-wrap justify-between gap-2 text-sm"><dt className="capitalize text-zinc-300">{muscle.muscle.replaceAll("_", " ")}</dt><dd>{muscle.directSets.toFixed(1)} direct · {muscle.secondaryCredit.toFixed(1)} secondary credit</dd></div>)}</dl></Card> : null}
      <details className="rounded-xl border border-white/[0.07] p-4 text-sm"><summary className="cursor-pointer text-zinc-400">Evidence scope and limitations</summary><ul className="mt-3 list-disc space-y-2 pl-4 text-xs leading-5 text-zinc-500">{evidence.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}</ul></details>
    </div>
  );
}

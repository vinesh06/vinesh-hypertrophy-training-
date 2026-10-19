import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import {
  RebuiltProgramEmptyState,
  RebuiltProgramPlan,
} from "@/components/program/rebuilt-program-plan";
import { createClient } from "@/lib/supabase/server";
import {
  loadV2RebuiltProgram,
  loadSlotAlternatives,
  v2ProgrammeSelectionMessage,
} from "@/lib/training-rebuild-data";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";

type Exercise = { id: string; order_index: number; target_sets: number; rep_min: number; rep_max: number; rir_target: string | null; rest_seconds: number; intensity_technique: string | null; intensity_note: string | null; superset_group: string | null; progression_increment: number; default_working_weight: number | null; is_active: boolean; exercises: { name: string; category: string } | { name: string; category: string }[] | null };
type WorkoutDay = { id: string; day_of_week: number; name: string; workout_exercises: Exercise[] };
type Program = { name: string; duration_weeks: number; workout_days: WorkoutDay[] };

const schedule = [{ dayOfWeek: 1, title: "Monday — Upper A + Abs" }, { dayOfWeek: 2, title: "Tuesday — Lower A" }, { dayOfWeek: 3, title: "Wednesday — Rest" }, { dayOfWeek: 4, title: "Thursday — Push + Abs" }, { dayOfWeek: 5, title: "Friday — Pull" }, { dayOfWeek: 6, title: "Saturday — Lower B + Arm Specialization + Abs" }, { dayOfWeek: 0, title: "Sunday — Rest" }];
function restText(seconds: number) { const minutes = Math.floor(seconds / 60); const remainder = seconds % 60; return remainder ? (minutes ? minutes + " min " : "") + remainder + " sec rest" : minutes + " min rest"; }

export default async function ProgramPage() {
  const supabase = await createClient();
  if (isRebuiltTrainingRolloutEnabled()) {
    const rebuiltProgram = await loadV2RebuiltProgram(supabase);
    if (rebuiltProgram.error) {
      return <div className="mx-auto max-w-5xl space-y-7"><PageHeader eyebrow="FULL PROGRAM" title="Your rebuilt training plan" description="We couldn’t load the active programme." /><EmptyState title="Programme unavailable" description="Please try again shortly. Your existing training data has not been changed." /></div>;
    }
    if (rebuiltProgram.data.kind === "not_installed") return <RebuiltProgramEmptyState />;
    if (rebuiltProgram.data.kind !== "active") return <div className="mx-auto max-w-5xl space-y-7"><PageHeader eyebrow="FULL PROGRAM" title="V2 training plan" description="V2 is not available for this account." /><EmptyState title="V2 programme unavailable" description={v2ProgrammeSelectionMessage(rebuiltProgram.data)} /></div>;
    const slotPlans = await Promise.all(rebuiltProgram.data.slots.map(async (slot) => ({
      slot,
      alternatives: await loadSlotAlternatives(supabase, slot.id),
    })));
    const failedPlan = slotPlans.find((plan) => plan.alternatives.error);
    if (failedPlan) {
      return <div className="mx-auto max-w-5xl space-y-7"><PageHeader eyebrow="FULL PROGRAM" title="Your rebuilt training plan" description="We couldn’t load the exercise prescriptions." /><EmptyState title="Programme unavailable" description="Please try again shortly. Your existing training data has not been changed." /></div>;
    }
    return <RebuiltProgramPlan program={rebuiltProgram.data.program} slotPlans={slotPlans.map((plan) => ({ slot: plan.slot, alternatives: plan.alternatives.data! }))} />;
  }
  const { data } = await supabase.from("programs").select("name, duration_weeks, workout_days(id, day_of_week, name, workout_exercises(id, order_index, target_sets, rep_min, rep_max, rir_target, rest_seconds, intensity_technique, intensity_note, superset_group, progression_increment, default_working_weight, is_active, exercises(name, category)))").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const program = data as Program | null;
  if (!program) return <div className="mx-auto max-w-5xl space-y-7"><PageHeader eyebrow="FULL PROGRAM" title="Your weekly training plan" description="Install your programme from Home to view its weekly structure." /><EmptyState title="No programme installed" description="Your 12-week hypertrophy plan will appear here once it is installed." /></div>;

  return <div className="mx-auto max-w-5xl space-y-7"><PageHeader eyebrow="FULL PROGRAM" title="The complete training week." description={`${program.name} · ${program.duration_weeks} weeks · View-only reference for every scheduled day.`} /><div className="grid gap-4 lg:grid-cols-2">{schedule.map(({ title, dayOfWeek }) => {
    const day = program.workout_days.find((item) => item.day_of_week === dayOfWeek);
    const exercises = [...(day?.workout_exercises || [])].filter((exercise) => exercise.is_active).sort((a, b) => a.order_index - b.order_index);
    const isRest = !exercises.length;
    return <Card key={title} className={isRest ? "border-white/[0.07] bg-black/10" : "border-white/[0.1]"}><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold tracking-[0.15em] text-zinc-500">DAY {dayOfWeek === 0 ? 7 : dayOfWeek}</p><h2 className="mt-1 text-lg font-semibold tracking-tight">{title}</h2></div><Badge className={isRest ? "border-white/[0.08] bg-white/[0.04] text-zinc-500" : ""}>{isRest ? "REST" : `${exercises.length} EXERCISES`}</Badge></div>{isRest ? <p className="mt-4 text-sm leading-6 text-zinc-500">No programmed lifting. Recovery supports the work you do on training days.</p> : <ol className="mt-5 space-y-3">{exercises.map((exercise) => { const catalog = Array.isArray(exercise.exercises) ? exercise.exercises[0] : exercise.exercises; const technique = exercise.intensity_technique ? `${exercise.intensity_technique}${exercise.intensity_note ? ` — ${exercise.intensity_note}` : ""}` : null; const progression = exercise.default_working_weight !== null ? `Baseline +${Number(exercise.default_working_weight).toFixed(1)} kg · progress +${Number(exercise.progression_increment).toFixed(1)} kg` : `Progress +${Number(exercise.progression_increment).toFixed(1)} kg when target is achieved`; return <li key={exercise.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3"><div className="flex items-start justify-between gap-3"><div><p className="text-xs text-zinc-500">{exercise.order_index}. {catalog?.category || "Exercise"}</p><h3 className="mt-0.5 font-medium text-zinc-100">{catalog?.name || "Exercise"}</h3></div>{technique ? <span className="rounded-full border border-orange-300/15 bg-orange-300/[0.06] px-2 py-1 text-[10px] font-bold text-orange-100">{technique}</span> : null}</div><p className="mt-2 text-sm text-zinc-300">{exercise.target_sets} × {exercise.rep_min}–{exercise.rep_max} reps{exercise.rir_target ? ` · RIR ${exercise.rir_target}` : ""} · {restText(exercise.rest_seconds)}</p><p className="mt-1 text-xs leading-5 text-zinc-500">{progression}{exercise.superset_group ? ` · Superset ${exercise.superset_group}` : ""}</p></li>; })}</ol>}</Card>; })}</div></div>;
}

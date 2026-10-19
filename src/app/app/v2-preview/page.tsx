import { RebuiltProgramPlan } from "@/components/program/rebuilt-program-plan";
import { Card } from "@/components/ui/card";
import { v2PreviewProgram, v2PreviewSlotPlans } from "@/lib/v2-programme-preview";

export default function V2PreviewPage() {
  return <div className="space-y-5"><Card className="mx-auto max-w-5xl border-amber-300/25 bg-amber-300/[0.07]"><p className="text-xs font-bold tracking-[0.15em] text-amber-100">LOCAL V2 PREVIEW · NO DATABASE WRITES</p><p className="mt-2 text-sm leading-6 text-zinc-200">This is the authoritative five-day V2 definition rendered locally for review. It does not load, install, modify, or reset any Supabase programme, session, exercise, set, or preference.</p></Card><RebuiltProgramPlan program={v2PreviewProgram} slotPlans={v2PreviewSlotPlans} /></div>;
}

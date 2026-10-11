import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { Button } from "@/components/ui/button";
import { AnalystEvidenceView } from "@/components/analyst/analyst-evidence";
import { createClient } from "@/lib/supabase/server";
import { loadAnalystEvidence } from "@/lib/training-analyst-context";
import { userTrainingTimeZone } from "@/lib/training-calendar-server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";
import { validateAnalystRequest } from "@/lib/training-coach.mjs";
import { canUseTrainingAnalyst } from "@/lib/training-analyst";
import { AnalystConversation } from "@/components/analyst/analyst-conversation";

export default async function AnalystPage({ searchParams }: { searchParams: Promise<{ session?: string; exercise?: string; equipment?: string }> }) {
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect("/login");
  const params = await searchParams;
  let input: ReturnType<typeof validateAnalystRequest>;
  let evidence;
  try {
    input = validateAnalystRequest({
      ...(params.session ? { sessionId: params.session } : {}),
      ...(params.exercise ? { exerciseId: params.exercise } : {}),
      availableEquipment: params.equipment ? params.equipment.split(",").map((value) => value.trim()).filter(Boolean) : [],
    });
    evidence = await loadAnalystEvidence(client, user.id, isRebuiltTrainingRolloutEnabled(), await userTrainingTimeZone(), input);
  } catch {
    return <div className="mx-auto max-w-4xl space-y-6"><PageHeader eyebrow="TRAINING ANALYST" title="Your coaching evidence" /><EmptyState title="Training evidence unavailable" description="Check the workout or equipment selection and try again. Your training records have not changed." /></div>;
  }
  return <div className="mx-auto max-w-4xl space-y-6"><PageHeader eyebrow="TRAINING ANALYST" title="Make the next set count." description="Exercise-specific targets and practical alternatives from your logged training." />
    <form action="/app/analyst" method="get" className="rounded-2xl border border-white/[0.09] bg-white/[0.035] p-4">
      {params.session ? <input type="hidden" name="session" value={params.session} /> : null}
      {params.exercise ? <input type="hidden" name="exercise" value={params.exercise} /> : null}
      <label htmlFor="analyst-equipment" className="text-xs font-semibold text-zinc-400">Available equipment (optional, separated by commas)</label>
      <div className="mt-2 flex flex-col gap-3 sm:flex-row"><input id="analyst-equipment" name="equipment" maxLength={800} defaultValue={params.equipment || ""} placeholder="dumbbells, bench" className="min-h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-lime-300/60" /><Button type="submit" variant="secondary">Review alternatives</Button></div>
    </form>
    <AnalystEvidenceView evidence={evidence} />
    <AnalystConversation sessionId={input!.sessionId} exerciseId={input!.exerciseId} availableEquipment={input!.availableEquipment} available={canUseTrainingAnalyst()} />
  </div>;
}

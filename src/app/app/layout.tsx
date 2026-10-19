import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app/app-shell";
import { TrainingTimeZoneSync } from "@/components/app/training-time-zone-sync";
import { V2ProvisioningGate } from "@/components/app/v2-provisioning-gate";
import { createClient } from "@/lib/supabase/server";
export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  let supabase;
  try { supabase = await createClient(); } catch { redirect("/login?error=configuration"); }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
  const displayName = profile?.display_name || user.user_metadata.display_name || user.email?.split("@")[0] || "Athlete";
  return <AppShell displayName={displayName}><TrainingTimeZoneSync /><V2ProvisioningGate />{children}</AppShell>;
}

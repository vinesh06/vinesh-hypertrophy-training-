import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { ProfileSettings } from "@/components/app/profile-settings";
export default async function ProfilePage() { const supabase = await createClient(); const { data: { user } } = await supabase.auth.getUser(); if (!user) return null; const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(); return <div className="mx-auto max-w-2xl space-y-7"><PageHeader eyebrow="PROFILE & SETTINGS" title={profile?.display_name ? "Welcome, " + profile.display_name : "Your profile"} description="Manage your account while your program keeps progression settings per exercise." /><Card><ProfileSettings userId={user.id} initialName={profile?.display_name || ""} email={user.email || ""} /></Card></div>; }

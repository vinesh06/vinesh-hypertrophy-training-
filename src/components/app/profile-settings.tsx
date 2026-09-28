"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";

export function ProfileSettings({ userId, initialName, email }: { userId: string; initialName: string; email: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const displayName = name.trim();
    if (!displayName || displayName.length > 80) return setMessage("Use a display name between 1 and 80 characters.");
    setSaving(true); setMessage(null);
    const { error } = await createClient().from("profiles").update({ display_name: displayName }).eq("id", userId);
    setSaving(false);
    if (error) return setMessage("Could not save your profile. Please try again.");
    setMessage("Profile saved."); router.refresh();
  }
  async function signOut() { await createClient().auth.signOut(); router.replace("/login"); router.refresh(); }
  return <div className="space-y-6"><form onSubmit={save} className="space-y-4"><Input label="Display name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /><div><p className="text-sm font-medium text-zinc-300">Email</p><p className="mt-2 text-sm text-zinc-500">{email}</p></div><p className="text-xs leading-5 text-zinc-500">Weights are recorded in kilograms in this program. Progression increments come from each programmed exercise.</p>{message ? <p role="status" className="text-sm text-zinc-300">{message}</p> : null}<Button type="submit" loading={saving}>Save profile</Button></form><div className="border-t border-white/[0.08] pt-5"><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">ACCOUNT</p><Button variant="danger" onClick={signOut} className="mt-3">Log out</Button></div></div>;
}

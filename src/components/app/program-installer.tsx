"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
export function ProgramInstaller() {
  const router = useRouter(); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  async function install() { setError(null); setLoading(true); const { error: installError } = await createClient().rpc("bootstrap_hypertrophy_program"); setLoading(false); if (installError) return setError(installError.message); router.refresh(); }
  return <div className="space-y-3"><Button loading={loading} onClick={install}>Install my 12-week program</Button>{error ? <p className="text-sm text-red-300">{error}</p> : null}</div>;
}

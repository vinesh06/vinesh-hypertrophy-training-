"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type ProvisioningResponse = { status?: "deferred" | "provisioned" | "not_pending"; error?: string };

export function V2ProvisioningGate() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  const provision = useCallback(async () => {
    try {
      const result = await fetch("/api/training/v2-provision", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      const body = await result.json() as ProvisioningResponse;
      if (!result.ok && result.status !== 202) {
        setError(body.error || "V2 programme setup could not be completed. Existing programmes were not changed.");
        return;
      }
      if (body.status === "provisioned") router.refresh();
    } catch {
      setError("V2 programme setup could not be completed. Existing programmes were not changed.");
    }
  }, [router]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void provision(); }, 0);
    return () => window.clearTimeout(timer);
  }, [provision]);

  if (!error) return null;
  return <div role="alert" className="mx-auto max-w-5xl rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-100">{error}<button type="button" className="ml-3 font-semibold underline" onClick={() => { setError(null); void provision(); }}>Retry setup</button></div>;
}

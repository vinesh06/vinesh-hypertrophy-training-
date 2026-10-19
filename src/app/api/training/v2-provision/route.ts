import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isRebuiltTrainingRolloutEnabled } from "@/lib/training-rebuild-rollout";

function response(body: Record<string, string>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  let expectedOrigin: string;
  try {
    expectedOrigin = new URL(request.url).origin;
    if (!origin || new URL(origin).origin !== origin || origin !== expectedOrigin) throw new Error("Invalid origin");
  } catch {
    return response({ error: "Invalid provisioning request." }, 403);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return response({ error: "Authentication required." }, 401);

  // Keep rollout approval server-only. A disabled rollout makes no RPC call
  // and never falls back to the legacy installer.
  if (!isRebuiltTrainingRolloutEnabled()) {
    return response({ status: "deferred" }, 202);
  }

  const { data, error } = await supabase.rpc("provision_pending_v2_program");
  if (error) {
    return response(
      { error: "V2 programme setup could not be completed. Existing programmes were not changed." },
      409,
    );
  }

  return response({ status: data ? "provisioned" : "not_pending" });
}

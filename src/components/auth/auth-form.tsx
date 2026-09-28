"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { persistTrainingTimeZone } from "@/lib/training-calendar";

function message(error?: string | null) {
  if (error === "configuration") return "Connect Supabase before signing in. Add the URL and publishable key to .env.local.";
  return null;
}

function authError(reason: unknown, action: "login" | "signup") {
  const detail = reason instanceof Error ? reason.message.toLowerCase() : "";
  if (detail.includes("already registered") || detail.includes("already exists")) return "An account with this email already exists.";
  if (detail.includes("invalid login credentials") || detail.includes("invalid email or password")) return "Invalid email or password.";
  if (detail.includes("rate limit") || detail.includes("too many requests")) return "Too many attempts. Please wait a moment and try again.";
  if (detail.includes("email signups are disabled")) return "Email signups are unavailable right now. Please try again shortly.";
  if (detail.includes("password") && (detail.includes("weak") || detail.includes("least"))) return "Use a stronger password with at least 8 characters.";
  if (detail.includes("network") || detail.includes("fetch")) return "Unable to connect to authentication service. Please try again.";
  return action === "login" ? "Unable to log in. Please try again." : "Unable to create your account. Please try again.";
}

export function LoginForm() {
  const router = useRouter(); const search = useSearchParams();
  const [error, setError] = useState(message(search.get("error"))); const [loading, setLoading] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(null); setLoading(true);
    const data = new FormData(event.currentTarget);
    try {
      const { error: signInError } = await createClient().auth.signInWithPassword({ email: String(data.get("email")), password: String(data.get("password")) });
      if (signInError) throw signInError;
      const { error: programError } = await createClient().rpc("bootstrap_hypertrophy_program");
      if (programError) throw programError;
      persistTrainingTimeZone(); router.replace(search.get("next") || "/app"); router.refresh();
    } catch (reason) { setError(authError(reason, "login")); }
    finally { setLoading(false); }
  }
  const configured = isSupabaseConfigured(); const configurationError = !configured ? "Connect Supabase before signing in. Add the URL and publishable key to .env.local." : null;
  return <form onSubmit={submit} className="space-y-5"><Input label="Email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required /><Input label="Password" name="password" type="password" autoComplete="current-password" placeholder="Your password" required />{error || configurationError ? <p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2 text-sm text-red-200">{error || configurationError}</p> : null}<Button type="submit" loading={loading} disabled={!configured} className="w-full">Log In</Button><p className="text-center text-sm text-zinc-500">New to the program? <Link className="font-semibold text-lime-300 hover:text-lime-200" href="/signup">Create Account</Link></p></form>;
}

export function SignupForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(null); setNotice(null);
    const data = new FormData(event.currentTarget); const password = String(data.get("password")); const confirm = String(data.get("confirmPassword"));
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    if (password !== confirm) return setError("Passwords do not match.");
    setLoading(true);
    try {
      const { data: authData, error: signUpError } = await createClient().auth.signUp({ email: String(data.get("email")), password, options: { data: { display_name: String(data.get("displayName")) } } });
      if (signUpError) throw signUpError;
      if (authData.session) {
        const { error: programError } = await createClient().rpc("bootstrap_hypertrophy_program");
        if (programError) throw programError;
        persistTrainingTimeZone(); router.replace("/app"); router.refresh();
      } else setError("Your account was created, but automatic sign-in is unavailable. Please check the Supabase email confirmation setting.");
    } catch (reason) { setError(authError(reason, "signup")); }
    finally { setLoading(false); }
  }
  const configured = isSupabaseConfigured(); const configurationError = !configured ? "Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local to create an account." : null;
  return <form onSubmit={submit} className="space-y-5"><Input label="Display name" name="displayName" autoComplete="name" placeholder="Your name" required maxLength={80} /><Input label="Email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required /><Input label="Password" name="password" type="password" autoComplete="new-password" placeholder="At least 8 characters" required /><Input label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password" placeholder="Repeat password" required />{error || configurationError ? <p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2 text-sm text-red-200">{error || configurationError}</p> : null}{notice ? <p className="rounded-xl border border-lime-300/15 bg-lime-300/10 px-3 py-2 text-sm text-lime-100">{notice}</p> : null}<Button type="submit" loading={loading} disabled={!configured} className="w-full">Create Account</Button><p className="text-center text-sm text-zinc-500">Already training with us? <Link className="font-semibold text-lime-300 hover:text-lime-200" href="/login">Log In</Link></p></form>;
}

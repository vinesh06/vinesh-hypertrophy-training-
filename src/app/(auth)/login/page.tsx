import { Card } from "@/components/ui/card";
import { LoginForm } from "@/components/auth/auth-form";
import { Suspense } from "react";
export default function LoginPage() { return <Card className="p-6 sm:p-8"><p className="text-[11px] font-bold tracking-[0.18em] text-lime-300">WELCOME BACK</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Ready for your next set?</h1><p className="mt-3 text-sm leading-6 text-zinc-400">Pick up exactly where you left off.</p><div className="mt-7"><Suspense fallback={null}><LoginForm /></Suspense></div></Card>; }

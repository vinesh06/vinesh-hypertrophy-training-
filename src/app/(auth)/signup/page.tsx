import { Card } from "@/components/ui/card";
import { SignupForm } from "@/components/auth/auth-form";
export default function SignupPage() { return <Card className="p-6 sm:p-8"><p className="text-[11px] font-bold tracking-[0.18em] text-lime-300">START TRAINING</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Build strength with intent.</h1><p className="mt-3 text-sm leading-6 text-zinc-400">Create your account and we’ll prepare your program.</p><div className="mt-7"><SignupForm /></div></Card>; }

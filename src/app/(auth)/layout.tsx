import type { ReactNode } from "react";
import Link from "next/link";
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#090b0f] px-5 py-10 text-white"><div className="pointer-events-none absolute -left-32 top-0 h-96 w-96 rounded-full bg-lime-300/[0.045] blur-3xl" /><div className="relative w-full max-w-md"><Link href="/" className="mb-10 block"><p className="text-xs font-bold tracking-[0.24em] text-lime-300">VINESH</p><p className="mt-1 text-sm font-semibold tracking-[0.08em] text-white">HYPERTROPHY</p></Link>{children}<p className="mt-8 text-center text-xs leading-5 text-zinc-600">Built for focused training, one working set at a time.</p></div></main>;
}

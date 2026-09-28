"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {}, []);
  return <div className="mx-auto flex min-h-64 max-w-md flex-col justify-center text-center"><p className="text-xs font-bold tracking-[0.16em] text-zinc-500">SOMETHING WENT WRONG</p><h1 className="mt-2 text-2xl font-semibold">Your training data is safe.</h1><p className="mt-3 text-sm leading-6 text-zinc-400">We couldn’t load this screen. Check your connection and try again.</p><Button onClick={reset} className="mt-6 self-center">Try again</Button></div>;
}

import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <section className={cn("rounded-2xl border border-white/[0.09] bg-white/[0.035] p-5 shadow-[0_8px_24px_rgba(0,0,0,0.1)]", className)} {...props} />;
}

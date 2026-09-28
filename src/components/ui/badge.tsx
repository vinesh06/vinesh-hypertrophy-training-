import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";
export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={cn("inline-flex items-center rounded-full border border-lime-300/15 bg-lime-300/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-lime-200", className)} {...props} />;
}

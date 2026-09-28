import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string };
export function Input({ label, error, className, id, ...props }: Props) {
  const inputId = id ?? props.name;
  return <label className="block space-y-2" htmlFor={inputId}><span className="text-sm font-medium text-zinc-300">{label}</span><input id={inputId} className={cn("h-12 w-full rounded-xl border bg-black/20 px-3 text-white outline-none transition placeholder:text-zinc-600 focus:border-lime-300/60 focus:ring-2 focus:ring-lime-300/10", error ? "border-red-400/70" : "border-white/10", className)} {...props} />{error ? <span className="block text-xs text-red-300">{error}</span> : null}</label>;
}

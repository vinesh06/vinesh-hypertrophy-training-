import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; loading?: boolean };
export function Button({ className, variant = "primary", loading, children, disabled, ...props }: Props) {
  const variants = { primary: "bg-lime-300 text-zinc-950 hover:bg-lime-200", secondary: "border border-white/10 bg-white/[0.06] text-white hover:bg-white/10", ghost: "text-zinc-400 hover:bg-white/[0.06] hover:text-white", danger: "border border-red-400/20 bg-red-400/10 text-red-200 hover:bg-red-400/15" };
  return <button className={cn("inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold transition-[transform,background-color,color,border-color,opacity] duration-150 ease-out touch-manipulation outline-none active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-lime-300/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090b0f] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-50", variants[variant], className)} disabled={disabled || loading} {...props}>{loading ? "Please wait…" : children}</button>;
}

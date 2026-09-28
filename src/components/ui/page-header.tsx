import type { ReactNode } from "react";
export function PageHeader({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <header className="flex flex-wrap items-end justify-between gap-4"><div>{eyebrow ? <p className="mb-2 text-[11px] font-bold tracking-[0.18em] text-lime-300">{eyebrow}</p> : null}<h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{title}</h1>{description ? <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-400">{description}</p> : null}</div>{action}</header>;
}

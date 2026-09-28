import { Card } from "./card";
export function EmptyState({ title, description }: { title: string; description: string }) {
  return <Card className="border-dashed text-center"><p className="font-medium text-white">{title}</p><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-zinc-500">{description}</p></Card>;
}
export function LoadingState({ label = "Loading your training data…" }: { label?: string }) {
  return <div className="flex min-h-48 items-center justify-center text-sm text-zinc-500"><span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-lime-300 border-t-transparent" />{label}</div>;
}

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const items = [
  { href: "/app", label: "Home", icon: "⌂", exact: true },
  { href: "/app/workout", label: "Workout", icon: "◐" },
  { href: "/app/program", label: "Plan", icon: "≡" },
  { href: "/app/v2-preview", label: "V2 Preview", icon: "⌁" },
  { href: "/app/history", label: "History", icon: "▤" },
  { href: "/app/progress", label: "Progress", icon: "⌁" },
  { href: "/app/muscles", label: "Muscles", icon: "◈" },
  { href: "/app/profile", label: "Profile", icon: "◎" },
];

function active(pathname: string, href: string, exact?: boolean) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");
}

function NavLink({ item, mobile = false }: { item: (typeof items)[number]; mobile?: boolean }) {
  const pathname = usePathname();
  const isActive = active(pathname, item.href, item.exact);
  return <Link href={item.href} className={cn(mobile ? "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] font-medium" : "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium", isActive ? "bg-lime-300/10 text-lime-200" : "text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200")}>
    <span className={cn(mobile ? "text-lg leading-none" : "text-base")}>{item.icon}</span><span>{item.label}</span>
  </Link>;
}

export function Sidebar({ displayName }: { displayName: string }) {
  const router = useRouter();
  async function signOut() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }
  return <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-white/[0.07] bg-[#0b0e13] px-4 py-6 lg:flex">
    <Link href="/app" className="px-3"><p className="text-xs font-bold tracking-[0.22em] text-lime-300">VINESH</p><p className="mt-1 text-sm font-semibold tracking-wide text-white">HYPERTROPHY</p></Link>
    <nav className="mt-10 space-y-1">{items.map((item) => <NavLink item={item} key={item.href} />)}</nav>
    <div className="mt-auto border-t border-white/[0.07] pt-4">
      <Link href="/app/profile" className="mb-3 block rounded-xl px-3 py-2 text-sm text-zinc-400 hover:bg-white/[0.05]">⚙ Settings</Link>
      <p className="truncate px-3 pb-3 text-xs text-zinc-600">{displayName}</p>
      <Button variant="ghost" className="w-full justify-start" onClick={signOut}>↪ Log Out</Button>
    </div>
  </aside>;
}

export function MobileNav() {
  return <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-white/[0.08] bg-[#0b0e13]/95 px-1 pb-[max(env(safe-area-inset-bottom),0.25rem)] pt-1 backdrop-blur lg:hidden">{items.map((item) => <NavLink mobile item={item} key={item.href} />)}</nav>;
}

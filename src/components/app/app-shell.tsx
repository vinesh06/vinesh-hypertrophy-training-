import type { ReactNode } from "react";
import { MobileNav, Sidebar } from "./navigation";

export function AppShell({ children, displayName }: { children: ReactNode; displayName: string }) {
  return <div className="min-h-screen bg-[#090b0f] text-white"><Sidebar displayName={displayName} /><main className="mx-auto min-h-screen max-w-7xl px-5 pb-24 pt-7 sm:px-8 lg:ml-64 lg:max-w-none lg:px-10 lg:pb-10 lg:pt-10">{children}</main><MobileNav /></div>;
}

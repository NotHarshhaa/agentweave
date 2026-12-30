import type { ReactNode } from "react";
import { SidebarTrigger } from "@agentweave/ui/components/sidebar";

export function PageHeader({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
      <SidebarTrigger className="-ml-1" />
      <h1 className="min-w-0 flex-1 truncate font-medium text-lg tracking-tight">{title}</h1>
      {children}
    </header>
  );
}

export function PageBody({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 md:px-8">
        {children}
      </div>
    </main>
  );
}

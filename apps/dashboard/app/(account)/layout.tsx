import type { ReactNode } from "react";
import { Logo } from "@agentweave/ui/components/logo";

/** The pages for people who are not signed in yet. */
export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center p-6">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Logo className="size-10" />
        {children}
      </div>
    </main>
  );
}

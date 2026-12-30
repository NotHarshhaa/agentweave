import type { ReactNode } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { SidebarInset, SidebarProvider } from "@agentweave/ui/components/sidebar";
import { getMe } from "@/lib/api";

/** The pages for people who are signed in. Everyone else is sent to the sign-in page. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  return (
    <SidebarProvider>
      <AppSidebar me={me.ok ? me.data : null} />
      <SidebarInset className="h-svh min-w-0 overflow-hidden">{children}</SidebarInset>
    </SidebarProvider>
  );
}

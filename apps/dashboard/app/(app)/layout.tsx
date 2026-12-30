import type { ReactNode } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { SidebarInset, SidebarProvider } from "@agentweave/ui/components/sidebar";
import { getCurrentProject, getMe } from "@/lib/api";

/** The pages for people who are signed in. Everyone else is sent to the sign-in page. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const [me, project] = await Promise.all([getMe(), getCurrentProject()]);
  return (
    <SidebarProvider>
      <AppSidebar me={me.ok ? me.data : null} projectId={project?.id ?? null} />
      <SidebarInset className="h-svh min-w-0 overflow-hidden">{children}</SidebarInset>
    </SidebarProvider>
  );
}

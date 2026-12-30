import { cookies } from "next/headers";
import type { CSSProperties, ReactNode } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { SidebarInset, SidebarProvider } from "@agentweave/ui/components/sidebar";
import { getCurrentProject, getMe } from "@/lib/api";
import { cssWidth, OPEN_COOKIE, parseWidth, WIDTH_COOKIE } from "@/lib/sidebar-width";

/** The pages for people who are signed in. Everyone else is sent to the sign-in page. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const [me, project, jar] = await Promise.all([getMe(), getCurrentProject(), cookies()]);
  const width = parseWidth(jar.get(WIDTH_COOKIE)?.value);
  return (
    <SidebarProvider
      defaultOpen={jar.get(OPEN_COOKIE)?.value !== "false"}
      style={{ "--sidebar-width": cssWidth(width) } as CSSProperties}
    >
      <AppSidebar me={me.ok ? me.data : null} projectId={project?.id ?? null} width={width} />
      <SidebarInset className="h-svh min-w-0 overflow-hidden">{children}</SidebarInset>
    </SidebarProvider>
  );
}

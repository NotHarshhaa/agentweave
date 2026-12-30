"use client";

import {
  ActivityIcon,
  Building2Icon,
  ChartColumnIcon,
  CoinsIcon,
  ScrollTextIcon,
  WalletIcon,
  BotIcon,
  ClipboardCheckIcon,
  KeyRoundIcon,
  LibraryIcon,
  MessagesSquareIcon,
  MoonIcon,
  PlugIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SunIcon,
  UsersIcon,
  WorkflowIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { ProjectSwitcher } from "@/components/project-switcher";
import { SidebarResizer } from "@/components/sidebar-resizer";
import { canManageSomething } from "@/lib/types";
import type { Me } from "@/lib/types";
import { cn } from "@agentweave/ui/lib/utils";
import { Logo } from "@agentweave/ui/components/logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@agentweave/ui/components/sidebar";

const startLinks = [
  { href: "/", label: "New run", icon: SparklesIcon },
  { href: "/conversations", label: "Conversations", icon: MessagesSquareIcon },
];
const buildLinks = [
  { href: "/agents", label: "Agents", icon: BotIcon },
  { href: "/workflows", label: "Workflows", icon: WorkflowIcon },
  { href: "/memories", label: "Memories", icon: LibraryIcon },
  { href: "/datasets", label: "Datasets", icon: ClipboardCheckIcon },
];
const monitorLinks = [
  { href: "/runs", label: "Runs", icon: ActivityIcon },
  { href: "/approvals", label: "Approvals", icon: ShieldCheckIcon },
  { href: "/usage", label: "Usage", icon: ChartColumnIcon },
];
/** For the admins of an organization. */
const managerLinks = [
  { href: "/organization", label: "Organization", icon: Building2Icon },
  { href: "/budgets", label: "Budgets", icon: WalletIcon },
  { href: "/api-keys", label: "API keys", icon: KeyRoundIcon },
  { href: "/audit-log", label: "Audit log", icon: ScrollTextIcon },
];
/** For the admins of everything. */
const adminLinks = [
  { href: "/prices", label: "Model prices", icon: CoinsIcon },
  { href: "/mcp-servers", label: "MCP servers", icon: PlugIcon },
  { href: "/team", label: "Users", icon: UsersIcon },
];

/** The current page is a solid block. */
const itemClass =
  "px-3 data-[active=true]:bg-sidebar-primary data-[active=true]:text-sidebar-primary-foreground data-[active=true]:hover:bg-sidebar-primary data-[active=true]:hover:text-sidebar-primary-foreground";

export function AppSidebar({
  me,
  projectId,
  width,
}: {
  me: Me | null;
  projectId: string | null;
  /** In pixels, as the user left it. */
  width: number;
}) {
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const { setOpenMobile } = useSidebar();
  const groups = [
    { label: null, items: startLinks },
    { label: "Build", items: buildLinks },
    { label: "Monitor", items: monitorLinks },
    { label: "Organization", items: me && canManageSomething(me) ? managerLinks : [] },
    { label: "Installation", items: me?.role === "admin" ? adminLinks : [] },
  ].filter(({ items }) => items.length > 0);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg">
              <Link href="/" onClick={() => setOpenMobile(false)}>
                <Logo className="size-8!" />
                <span className="font-medium text-lg tracking-tight">AgentWeave</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {me && <ProjectSwitcher organizations={me.organizations} projectId={projectId} />}
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="gap-0">
        {groups.map((group) => (
          <SidebarGroup key={group.label} className="py-1.5">
            {group.label && (
              <SidebarGroupLabel className="px-3 uppercase tracking-wider">
                {group.label}
              </SidebarGroupLabel>
            )}
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {group.items.map(({ href, label, icon: Icon }) => {
                  const active =
                    href === "/" ? pathname === "/" : `${pathname}/`.startsWith(`${href}/`);
                  return (
                    <SidebarMenuItem key={href}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={label}
                        className={itemClass}
                      >
                        <Link
                          href={href}
                          aria-current={active ? "page" : undefined}
                          onClick={() => setOpenMobile(false)}
                        >
                          <Icon />
                          <span>{label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Switch theme"
              className={itemClass}
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            >
              <SunIcon className="dark:hidden" />
              <MoonIcon className="hidden dark:block" />
              <span>Switch theme</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {me && (
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                size="lg"
                isActive={pathname === "/account"}
                tooltip={`Signed in as ${me.name}`}
                className={cn(itemClass, "px-2")}
              >
                <Link href="/account" onClick={() => setOpenMobile(false)}>
                  <span className="flex size-8 shrink-0 items-center justify-center border bg-background font-medium text-foreground uppercase">
                    {me.name.trim().charAt(0)}
                  </span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate font-medium">{me.name}</span>
                    <span className="truncate text-xs capitalize opacity-70">{me.role}</span>
                  </span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarFooter>
      <SidebarResizer initialWidth={width} />
    </Sidebar>
  );
}

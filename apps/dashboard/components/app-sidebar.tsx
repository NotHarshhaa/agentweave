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
  UserRoundIcon,
  UsersIcon,
  WorkflowIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { ProjectSwitcher } from "@/components/project-switcher";
import { canManageSomething } from "@/lib/types";
import type { Me } from "@/lib/types";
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

const links = [
  { href: "/", label: "New run", icon: SparklesIcon },
  { href: "/conversations", label: "Conversations", icon: MessagesSquareIcon },
  { href: "/agents", label: "Agents", icon: BotIcon },
  { href: "/workflows", label: "Workflows", icon: WorkflowIcon },
  { href: "/memories", label: "Memories", icon: LibraryIcon },
  { href: "/datasets", label: "Datasets", icon: ClipboardCheckIcon },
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

export function AppSidebar({ me, projectId }: { me: Me | null; projectId: string | null }) {
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const { setOpenMobile } = useSidebar();
  const groups = [
    { label: null, items: links },
    { label: "Organization", items: me && canManageSomething(me) ? managerLinks : [] },
    { label: "Installation", items: me?.role === "admin" ? adminLinks : [] },
  ].filter(({ items }) => items.length > 0);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg">
              <Link href="/" onClick={() => setOpenMobile(false)}>
                <Logo className="size-8 shrink-0" />
                <span className="font-semibold tracking-tight">AgentWeave</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {me && <ProjectSwitcher organizations={me.organizations} projectId={projectId} />}
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {groups.map((group) => (
          <SidebarGroup key={group.label}>
            {group.label && <SidebarGroupLabel>{group.label}</SidebarGroupLabel>}
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map(({ href, label, icon: Icon }) => {
                  const active =
                    href === "/" ? pathname === "/" : `${pathname}/`.startsWith(`${href}/`);
                  return (
                    <SidebarMenuItem key={href}>
                      <SidebarMenuButton asChild isActive={active} tooltip={label}>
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
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Switch theme"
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
                isActive={pathname === "/account"}
                tooltip={`Signed in as ${me.name}`}
              >
                <Link href="/account" onClick={() => setOpenMobile(false)}>
                  <UserRoundIcon />
                  <span>{me.name}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

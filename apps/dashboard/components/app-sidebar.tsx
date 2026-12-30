"use client";

import {
  ActivityIcon,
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
import type { Me } from "@/lib/types";
import { Logo } from "@agentweave/ui/components/logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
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
];
const adminLinks = [
  { href: "/mcp-servers", label: "MCP servers", icon: PlugIcon },
  { href: "/team", label: "Team", icon: UsersIcon },
  { href: "/api-keys", label: "API keys", icon: KeyRoundIcon },
];

export function AppSidebar({ me }: { me: Me | null }) {
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const { setOpenMobile } = useSidebar();
  const shown = me?.role === "admin" ? [...links, ...adminLinks] : links;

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
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {shown.map(({ href, label, icon: Icon }) => {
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

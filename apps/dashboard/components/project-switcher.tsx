"use client";

import { CheckIcon, ChevronsUpDownIcon, FolderIcon } from "lucide-react";
import { Fragment } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@agentweave/ui/components/dropdown-menu";
import { SidebarMenuButton, SidebarMenuItem } from "@agentweave/ui/components/sidebar";
import { request } from "@/lib/client";
import type { Membership } from "@/lib/types";
import { useAction } from "@/lib/use-action";

/** Shows the current project. Hidden while there is no other to choose. */
export function ProjectSwitcher({
  organizations,
  projectId,
}: {
  organizations: Membership[];
  projectId: string | null;
}) {
  const { busy, act } = useAction();
  const projects = organizations.flatMap((organization) => organization.projects);
  const current = projects.find(({ id }) => id === projectId);
  if (!current || projects.length < 2) return null;
  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton
            variant="outline"
            disabled={busy}
            aria-label={`Project: ${current.name}`}
          >
            <FolderIcon />
            <span className="flex-1 truncate">{current.name}</span>
            <ChevronsUpDownIcon className="text-muted-foreground" />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56">
          {organizations
            .filter((organization) => organization.projects.length > 0)
            .map((organization) => (
              <Fragment key={organization.id}>
                <DropdownMenuLabel className="text-muted-foreground text-xs">
                  {organization.name}
                </DropdownMenuLabel>
                {organization.projects.map(({ id, name }) => (
                  <DropdownMenuItem
                    key={id}
                    onSelect={() =>
                      void act(async () => {
                        await request("POST", "/api/project", { id });
                        // What is on screen belongs to the other project.
                        window.location.assign("/");
                      })
                    }
                  >
                    <span className="flex-1 truncate">{name}</span>
                    {id === projectId && <CheckIcon aria-label="Current project" />}
                  </DropdownMenuItem>
                ))}
              </Fragment>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

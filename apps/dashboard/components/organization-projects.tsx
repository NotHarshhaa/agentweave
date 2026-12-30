"use client";

import { ConfirmButton } from "@/components/confirm-button";
import { NameForm } from "@/components/name-form";
import { Button } from "@agentweave/ui/components/button";
import { send } from "@/lib/client";
import type { Organization } from "@/lib/types";
import { useAction } from "@/lib/use-action";

/** The API refuses to archive this one. */
const DEFAULT_PROJECT_ID = "default";

export function OrganizationProjects({ organization }: { organization: Organization }) {
  const { busy, act } = useAction();
  const path = `/organizations/${organization.id}/projects`;
  const archive = (id: string, archived: boolean) =>
    act(() => send("PUT", `${path}/${id}`, { archived }));
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium text-sm">Projects</h2>
      {organization.projects.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {organization.projects.map(({ id, name, archivedAt }) => (
            <li key={id} className="flex items-center gap-3 p-4 text-sm">
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">{name}</span>{" "}
                <span className="font-mono text-muted-foreground text-xs">{id}</span>
                {archivedAt && <span className="text-muted-foreground"> (archived)</span>}
              </span>
              {archivedAt ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void archive(id, false)}
                >
                  Restore
                </Button>
              ) : (
                id !== DEFAULT_PROJECT_ID && (
                  <ConfirmButton
                    label="Archive"
                    title={`Archive ${name}?`}
                    text="Nobody can use it, and its API keys stop working, until you restore it. Runs that are under way go on. Nothing is deleted."
                    disabled={busy}
                    onConfirm={() => archive(id, true)}
                  />
                )
              )}
            </li>
          ))}
        </ul>
      )}
      <NameForm
        what="project"
        placeholder="Customer support"
        disabled={busy}
        onAdd={(input) => act(() => send("POST", path, input))}
      />
    </section>
  );
}

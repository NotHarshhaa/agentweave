"use client";

import type { UserRole } from "@agentweave/agent-core";
import { UserPlusIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { OneTimeSecret } from "@/components/one-time-secret";
import { RoleSelect } from "@/components/role-select";
import { Button } from "@agentweave/ui/components/button";
import { send } from "@/lib/client";
import type { Invite, User } from "@/lib/types";
import { useAction } from "@/lib/use-action";

export function TeamScreen({ users, invites }: { users: User[]; invites: Invite[] }) {
  const { busy, act } = useAction();
  const [role, setRole] = useState<UserRole>("member");
  const [link, setLink] = useState<{ title: string; url: string } | null>(null);

  const createLink = (path: string, title: string, body?: object) =>
    void act(async () => {
      const { token } = await send<{ token: string }>("POST", path, body);
      setLink({ title, url: `${window.location.origin}/join#${token}` });
    });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <RoleSelect label="Role of the new user" value={role} disabled={busy} onChange={setRole} />
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            createLink("/invites", `Send this link to the new ${role}. It works once.`, { role })
          }
        >
          <UserPlusIcon /> Create invite link
        </Button>
      </div>
      {link && <OneTimeSecret title={link.title} secret={link.url} />}
      <ul className="divide-y rounded-lg border">
        {users.map((user) => (
          <li key={user.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
            <div className="flex min-w-48 flex-1 flex-col">
              <span className="font-medium">
                {user.name}
                {user.disabledAt && <span className="text-muted-foreground"> (disabled)</span>}
              </span>
              <span className="break-all text-muted-foreground text-xs">{user.email}</span>
            </div>
            <RoleSelect
              label={`Role of ${user.name}`}
              value={user.role}
              disabled={busy}
              onChange={(next) => void act(() => send("PUT", `/users/${user.id}`, { role: next }))}
            />
            {user.disabledAt ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void act(() => send("PUT", `/users/${user.id}`, { disabled: false }))
                }
              >
                Enable
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    createLink(
                      `/users/${user.id}/password-reset`,
                      `Send this link to ${user.name}, to set a new password. It works once.`,
                    )
                  }
                >
                  Reset password
                </Button>
                <ConfirmButton
                  label="Disable"
                  title={`Disable ${user.name}?`}
                  text="They are signed out at once and cannot sign in until you enable them again."
                  disabled={busy}
                  onConfirm={() => act(() => send("PUT", `/users/${user.id}`, { disabled: true }))}
                />
              </>
            )}
          </li>
        ))}
      </ul>
      {invites.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-medium text-sm">Links that were not used yet</h2>
          <ul className="divide-y rounded-lg border">
            {invites.map((invite) => (
              <li key={invite.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1">
                  {invite.userId
                    ? `New password for ${users.find(({ id }) => id === invite.userId)?.name ?? "a user"}`
                    : `Invite for ${invite.role === "admin" ? "an admin" : "a member"}`}
                  <span className="text-muted-foreground"> by {invite.createdBy}</span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void act(() => send("DELETE", `/invites/${invite.id}`))}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

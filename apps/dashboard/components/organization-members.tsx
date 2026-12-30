"use client";

import type { UserRole } from "@agentweave/agent-core";
import { UserPlusIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { OneTimeSecret } from "@/components/one-time-secret";
import { RoleSelect } from "@/components/role-select";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { send } from "@/lib/client";
import type { Invite, Organization } from "@/lib/types";
import { useAction } from "@/lib/use-action";

export function OrganizationMembers({
  organization,
  invites,
}: {
  organization: Organization;
  invites: Invite[];
}) {
  const { busy, act } = useAction();
  const [role, setRole] = useState<UserRole>("member");
  const [email, setEmail] = useState("");
  const [link, setLink] = useState("");
  const path = `/organizations/${organization.id}/members`;

  const invite = () =>
    act(async () => {
      const body = { organizationId: organization.id, organizationRole: role };
      const { token } = await send<{ token: string }>("POST", "/invites", body);
      setLink(`${window.location.origin}/join#${token}`);
    });

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium text-sm">Members</h2>
      <p className="max-w-prose text-muted-foreground text-sm">
        Members build and run agents, and decide about tool calls. Admins also manage the
        organization, with its projects, members, API keys and budgets, and can read its audit log.
      </p>
      {organization.members.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {organization.members.map((member) => (
            <li key={member.userId} className="flex flex-wrap items-center gap-3 p-4 text-sm">
              <div className="flex min-w-48 flex-1 flex-col">
                <span className="font-medium">{member.name}</span>
                <span className="break-all text-muted-foreground text-xs">{member.email}</span>
              </div>
              <RoleSelect
                label={`Role of ${member.name}`}
                value={member.role}
                disabled={busy}
                onChange={(next) =>
                  void act(() => send("PUT", `${path}/${member.userId}`, { role: next }))
                }
              />
              <ConfirmButton
                label="Remove"
                title={`Remove ${member.name}?`}
                text={`They can no longer use the projects of ${organization.name}. Their account stays.`}
                disabled={busy}
                onConfirm={() => act(() => send("DELETE", `${path}/${member.userId}`))}
              />
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act(() => send("POST", path, { email, role })).then((ok) => ok && setEmail(""));
        }}
      >
        <RoleSelect
          label="Role of the new member"
          value={role}
          disabled={busy}
          onChange={setRole}
        />
        <Button size="sm" type="button" disabled={busy} onClick={() => void invite()}>
          <UserPlusIcon /> Create invite link
        </Button>
        <span className="text-muted-foreground text-sm">or</span>
        <Input
          aria-label="Email address of somebody with an account"
          placeholder="Email of somebody with an account"
          type="email"
          required
          className="h-8 max-w-64"
          value={email}
          disabled={busy}
          onChange={({ target }) => setEmail(target.value)}
        />
        <Button size="sm" type="submit" variant="outline" disabled={busy || !email}>
          Add
        </Button>
      </form>
      {link && (
        <OneTimeSecret title={`Send this link to the new ${role}. It works once.`} secret={link} />
      )}
      {invites.length > 0 && (
        <ul aria-label="Links that were not used yet" className="divide-y rounded-lg border">
          {invites.map(({ id, organizationRole, createdBy }) => (
            <li key={id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <span className="min-w-0 flex-1">
                Unused invite for {organizationRole === "admin" ? "an admin" : "a member"}
                <span className="text-muted-foreground"> by {createdBy}</span>
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void act(() => send("DELETE", `/invites/${id}`))}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

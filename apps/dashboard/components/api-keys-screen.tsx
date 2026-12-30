"use client";

import type { UserRole } from "@agentweave/agent-core";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { OneTimeSecret } from "@/components/one-time-secret";
import { RoleSelect } from "@/components/role-select";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { send } from "@/lib/client";
import type { ApiKey } from "@/lib/types";
import { useAction } from "@/lib/use-action";

export function ApiKeysScreen({ keys }: { keys: ApiKey[] }) {
  const { busy, act } = useAction();
  const [name, setName] = useState("");
  const [role, setRole] = useState<UserRole>("member");
  const [created, setCreated] = useState("");
  return (
    <>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act(async () => {
            const { key } = await send<{ key: string }>("POST", "/api-keys", { name, role });
            setCreated(key);
            setName("");
          });
        }}
      >
        <Input
          aria-label="Name of the new key"
          placeholder="What uses the key, such as Website"
          className="h-8 max-w-xs"
          value={name}
          disabled={busy}
          onChange={({ target }) => setName(target.value)}
        />
        <RoleSelect label="Role of the new key" value={role} disabled={busy} onChange={setRole} />
        <Button type="submit" size="sm" disabled={busy || !name.trim()}>
          <PlusIcon /> Create key
        </Button>
      </form>
      {created && (
        <OneTimeSecret title="Copy the key now, because it is not shown again" secret={created} />
      )}
      {keys.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {keys.map((key) => (
            <li key={key.id} className="flex items-center gap-3 p-4 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium">{key.name}</span>
              <span className="text-muted-foreground">
                {key.role === "admin" ? "Admin" : "Member"}
              </span>
              <ConfirmButton
                label="Revoke"
                title={`Revoke ${key.name}?`}
                text="Whatever uses this key stops working at once. This cannot be undone."
                disabled={busy}
                onConfirm={() => act(() => send("DELETE", `/api-keys/${key.id}`))}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

"use client";

import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { OneTimeSecret } from "@/components/one-time-secret";
import { ChoiceSelect } from "@/components/choice-select";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { send } from "@/lib/client";
import type { ApiKey } from "@/lib/types";
import { useAction } from "@/lib/use-action";

const ADMIN = "";

interface ApiKeysScreenProps {
  keys: ApiKey[];
  /** Those that the user can create keys for. */
  projects: { id: string; name: string }[];
  current: string | null;
  canCreateAdmins: boolean;
}

export function ApiKeysScreen({ keys, projects, current, canCreateAdmins }: ApiKeysScreenProps) {
  const { busy, act } = useAction();
  const [name, setName] = useState("");
  const first = projects.find(({ id }) => id === current) ?? projects[0];
  const [projectId, setProjectId] = useState(first?.id ?? ADMIN);
  const options = [
    ...projects.map(({ id, name: label }) => ({ value: id, label })),
    ...(canCreateAdmins ? [{ value: ADMIN, label: "Everything, as an admin" }] : []),
  ];
  const [created, setCreated] = useState("");
  return (
    <>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act(async () => {
            const scope = projectId === ADMIN ? { role: "admin" } : { projectId };
            const { key } = await send<{ key: string }>("POST", "/api-keys", { name, ...scope });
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
        <ChoiceSelect
          label="What the new key can use"
          value={projectId}
          options={options}
          disabled={busy}
          onChange={setProjectId}
        />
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
                {key.projectId === null
                  ? "Admin"
                  : (projects.find(({ id }) => id === key.projectId)?.name ?? key.projectId)}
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

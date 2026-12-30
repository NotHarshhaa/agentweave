"use client";

import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { toSlug } from "@/lib/agent-form";

interface NameFormProps {
  /** What is added, such as "project". */
  what: string;
  placeholder: string;
  disabled: boolean;
  onAdd: (input: { id: string; name: string }) => Promise<boolean>;
}

/** Adds something that only needs a name. Its id is made from that, and cannot change later. */
export function NameForm({ what, placeholder, disabled, onAdd }: NameFormProps) {
  const [name, setName] = useState("");
  const id = toSlug(name).slice(0, 60).replace(/-+$/, "");
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onAdd({ id, name }).then((ok) => ok && setName(""));
      }}
    >
      <Input
        aria-label={`Name of the new ${what}`}
        placeholder={placeholder}
        className="h-8 max-w-xs"
        value={name}
        disabled={disabled}
        onChange={({ target }) => setName(target.value)}
      />
      <Button type="submit" size="sm" disabled={disabled || !id}>
        <PlusIcon /> Add {what}
      </Button>
      {id && <span className="text-muted-foreground text-xs">Id: {id}</span>}
    </form>
  );
}

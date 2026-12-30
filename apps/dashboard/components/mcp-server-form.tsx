"use client";

import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { Field } from "@/components/field";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

const empty = { id: "", name: "", url: "", tokenVariable: "" };

export function McpServerForm() {
  const { busy, act } = useAction();
  const [values, setValues] = useState(empty);
  const input = (name: keyof typeof empty) => ({
    id: `mcp-${name}`,
    value: values[name],
    disabled: busy,
    autoComplete: "off",
    onChange: (event: { target: { value: string } }) =>
      setValues({ ...values, [name]: event.target.value }),
  });

  return (
    <form
      className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        const body = { ...values, tokenVariable: values.tokenVariable || null };
        void act(() => send("POST", "/mcp-servers", body)).then((ok) => ok && setValues(empty));
      }}
    >
      <Field label="Name" htmlFor="mcp-name">
        <Input {...input("name")} required placeholder="GitHub" />
      </Field>
      <Field label="Id" htmlFor="mcp-id" hint="Starts the names of its tools, as in github__search">
        <Input {...input("id")} required placeholder="github" className="font-mono" />
      </Field>
      <Field label="Address" htmlFor="mcp-url" hint="Its Streamable HTTP endpoint">
        <Input {...input("url")} required type="url" placeholder="https://example.com/mcp" />
      </Field>
      <Field
        label="Token variable (optional)"
        htmlFor="mcp-tokenVariable"
        hint="The variable in .env that holds the token. Do not enter the token here."
      >
        <Input
          {...input("tokenVariable")}
          placeholder="AGENTWEAVE_MCP_GITHUB"
          className="font-mono"
        />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" disabled={busy}>
          <PlusIcon /> {busy ? "Connecting…" : "Add server"}
        </Button>
      </div>
    </form>
  );
}

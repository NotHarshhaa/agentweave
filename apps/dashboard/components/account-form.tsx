"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { Field } from "@/components/field";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { messageOf, request } from "@/lib/client";

interface AccountField {
  name: string;
  label: string;
  hint?: string;
  type?: "email" | "password" | "text";
  autoComplete: string;
  minLength?: number;
}

/** A form that signs somebody in, then opens the dashboard. */
export function AccountForm({
  action,
  fields,
  submit,
  extra = {},
  children,
}: {
  action: "sign-in" | "join" | "reset";
  fields: AccountField[];
  submit: string;
  /** Sent along with what the user enters. */
  extra?: Record<string, string>;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget));
        setBusy(true);
        setError("");
        request("POST", `/api/session/${action}`, { ...values, ...extra }).then(
          // A full load, so that nothing remains of the time before.
          () => window.location.replace("/"),
          (reason: unknown) => {
            setError(messageOf(reason));
            setBusy(false);
          },
        );
      }}
    >
      {children}
      {fields.map(({ name, label, hint, type = "text", ...input }) => (
        <Field key={name} label={label} hint={hint} htmlFor={`account-${name}`}>
          <Input {...input} id={`account-${name}`} name={name} type={type} required />
        </Field>
      ))}
      {error && (
        <p role="alert" className="border-destructive border-l-2 pl-3 font-medium text-sm">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {submit}
      </Button>
    </form>
  );
}

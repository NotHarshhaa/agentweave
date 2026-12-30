"use client";

import { LogOutIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { request, send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

export function AccountScreen() {
  const { busy, act } = useAction();
  const [values, setValues] = useState({ current: "", next: "" });
  return (
    <>
      <form
        className="flex max-w-sm flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void act(() => send("POST", "/me/password", values)).then((ok) => {
            if (!ok) return;
            setValues({ current: "", next: "" });
            toast.success("Password changed. Other devices are signed out.");
          });
        }}
      >
        <h2 className="font-medium text-sm">Change your password</h2>
        <Field label="Current password" htmlFor="current">
          <Input
            id="current"
            type="password"
            autoComplete="current-password"
            required
            value={values.current}
            onChange={({ target }) => setValues({ ...values, current: target.value })}
          />
        </Field>
        <Field label="New password" htmlFor="next" hint="At least 12 characters">
          <Input
            id="next"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            value={values.next}
            onChange={({ target }) => setValues({ ...values, next: target.value })}
          />
        </Field>
        <Button type="submit" size="sm" className="w-fit" disabled={busy}>
          Change password
        </Button>
      </form>
      <Button
        size="sm"
        variant="outline"
        className="w-fit"
        disabled={busy}
        onClick={() =>
          void act(async () => {
            await request("DELETE", "/api/session/current");
            window.location.replace("/sign-in");
          })
        }
      >
        <LogOutIcon /> Sign out
      </Button>
    </>
  );
}

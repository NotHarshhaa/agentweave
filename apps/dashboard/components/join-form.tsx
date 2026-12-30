"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AccountForm } from "@/components/account-form";
import { messageOf, request } from "@/lib/client";

const password = {
  name: "password",
  label: "Password",
  hint: "At least 12 characters",
  type: "password",
  autoComplete: "new-password",
  minLength: 12,
} as const;

type State =
  | { status: "loading" }
  | { status: "failed"; message: string }
  | { status: "ready"; kind: "join" | "reset"; token: string };

/** Opened from a link whose token is after the #, which browsers do not send to servers. */
export function JoinForm() {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    const token = window.location.hash.slice(1);
    request<{ kind: "join" | "reset" }>("POST", "/api/invite", { token }).then(
      ({ kind }) => setState({ status: "ready", kind, token }),
      (error: unknown) => setState({ status: "failed", message: messageOf(error) }),
    );
  }, []);

  if (state.status === "loading") {
    return <p className="text-muted-foreground text-sm">Checking the link…</p>;
  }
  if (state.status === "failed") {
    return (
      <>
        <h1 className="font-semibold text-2xl tracking-tight">This link does not work</h1>
        <p className="text-muted-foreground text-sm">{state.message}</p>
        <Link href="/sign-in" className="text-sm underline underline-offset-4">
          Sign in instead
        </Link>
      </>
    );
  }
  const joining = state.kind === "join";
  return (
    <>
      <h1 className="font-semibold text-2xl tracking-tight">
        {joining ? "Join AgentWeave" : "Set a new password"}
      </h1>
      <AccountForm
        action={state.kind}
        extra={{ token: state.token }}
        submit={joining ? "Create account" : "Save and sign in"}
        fields={
          joining
            ? [
                { name: "name", label: "Name", autoComplete: "name" },
                { name: "email", label: "Email address", type: "email", autoComplete: "username" },
                password,
              ]
            : [password]
        }
      />
    </>
  );
}

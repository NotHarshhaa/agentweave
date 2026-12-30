"use client";

import { AccountForm } from "@/components/account-form";

export function SignInForm() {
  return (
    <AccountForm
      action="sign-in"
      submit="Sign in"
      fields={[
        { name: "email", label: "Email address", type: "email", autoComplete: "username" },
        {
          name: "password",
          label: "Password",
          type: "password",
          autoComplete: "current-password",
        },
      ]}
    />
  );
}

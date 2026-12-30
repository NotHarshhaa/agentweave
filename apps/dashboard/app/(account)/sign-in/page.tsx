import type { Metadata } from "next";
import { SignInForm } from "@/components/sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <>
      <h1 className="font-semibold text-2xl tracking-tight">Sign in to AgentWeave</h1>
      <SignInForm />
      <p className="text-muted-foreground text-xs">
        To join, or if you forgot your password, ask an admin for a link. The first admin gets
        theirs with <code className="font-mono text-foreground">pnpm user invite admin</code>.
      </p>
    </>
  );
}

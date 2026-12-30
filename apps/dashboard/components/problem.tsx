import { PlugZapIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@agentweave/ui/components/alert";
import type { ApiProblem } from "@/lib/api";

const help: Record<ApiProblem, { title: string; text: string; commands?: string[] }> = {
  no_key: {
    title: "Connect the dashboard to your API",
    text: "Create a key, set it as AGENTWEAVE_API_KEY in .env, then restart the dashboard.",
    commands: ['pnpm api-key create "Dashboard"'],
  },
  bad_key: {
    title: "The API refused the dashboard's key",
    text: "It may be revoked or mistyped. Create a new one, set it as AGENTWEAVE_API_KEY in .env, then restart the dashboard.",
    commands: ['pnpm api-key create "Dashboard"'],
  },
  unreachable: {
    title: "The API is not running",
    text: "Start the worker and the API in two terminals, then reload this page. If the API runs somewhere else, set AGENTWEAVE_API_URL in .env.",
    commands: ["pnpm worker", "pnpm api"],
  },
  not_found: { title: "Not found", text: "The API does not know this address." },
  failed: {
    title: "The API could not answer",
    text: "Something went wrong on the server. Its terminal shows the details.",
  },
};

export function Problem({ problem }: { problem: ApiProblem }) {
  const { title, text, commands } = help[problem];
  return (
    <Alert>
      <PlugZapIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{text}</p>
        {commands?.map((command) => (
          <code
            key={command}
            className="mt-1 block w-full rounded-md bg-muted px-3 py-2 font-mono text-foreground text-xs"
          >
            {command}
          </code>
        ))}
      </AlertDescription>
    </Alert>
  );
}

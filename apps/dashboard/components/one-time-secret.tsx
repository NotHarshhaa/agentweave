"use client";

import { CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@agentweave/ui/components/alert";
import { Button } from "@agentweave/ui/components/button";

/** Shows a secret that cannot be shown again. */
export function OneTimeSecret({ title, secret }: { title: string; secret: string }) {
  return (
    <Alert>
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <div className="mt-1 flex w-full items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded-md bg-muted px-3 py-2 font-mono text-foreground text-xs">
            {secret}
          </code>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="Copy"
            onClick={() =>
              void navigator.clipboard.writeText(secret).then(
                () => toast.success("Copied"),
                () => toast.error("Select and copy it yourself."),
              )
            }
          >
            <CopyIcon />
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

"use client";

import { Button } from "@agentweave/ui/components/button";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";

export function Command({ children, label }: { children: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <div className="flex items-start rounded-lg border bg-muted/40">
      <pre className="min-w-0 flex-1 overflow-x-auto p-4 font-mono text-sm leading-6">
        <code>{children}</code>
      </pre>
      <Button
        size="icon-sm"
        variant="ghost"
        className="m-2"
        aria-label={copied ? "Copied" : `Copy: ${label}`}
        onClick={() => {
          navigator.clipboard.writeText(children).then(
            () => setCopied(true),
            () => undefined,
          );
        }}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </div>
  );
}

"use client";

import { Button } from "@agentweave/ui/components/button";
import { cn } from "@agentweave/ui/lib/utils";
import { ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";
import { DotCanvas } from "@/components/dot-canvas";
import { VercelLogo } from "@/components/vercel-logo";
import { sdkParts } from "@/lib/ai-sdk";
import { waves } from "@/lib/dot-shapes";
import { AI_SDK_URL, GITHUB_URL } from "@/lib/links";

/** Which parts of the AI SDK are used, and what is built on top of each. */
export function SdkShowcase() {
  const [index, setIndex] = useState(0);
  const part = sdkParts[index]!;
  return (
    <div className="grid border lg:grid-cols-[2fr_3fr]">
      <div className="relative flex min-h-96 flex-col justify-between gap-10 overflow-hidden bg-primary p-6 text-primary-foreground md:p-8">
        <div className="absolute inset-0 opacity-60">
          <DotCanvas shape={waves} />
        </div>
        <div className="pointer-events-none relative grid flex-1 place-items-center">
          <div className="bg-primary p-10">
            <VercelLogo className="w-32 md:w-40" />
          </div>
        </div>
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <p className="bg-primary text-2xl tracking-tight">Vercel AI SDK</p>
          <Button asChild variant="secondary">
            <a href={AI_SDK_URL}>
              ai-sdk.dev <ArrowUpRightIcon />
            </a>
          </Button>
        </div>
      </div>
      <div className="flex min-w-0 flex-col border-t lg:border-t-0 lg:border-l">
        <div
          role="group"
          aria-label="Parts of the AI SDK"
          className="grid grid-cols-2 gap-px border-b bg-border sm:grid-cols-5"
        >
          {sdkParts.map(({ name }, other) => (
            <button
              key={name}
              type="button"
              aria-pressed={other === index}
              onClick={() => setIndex(other)}
              className={cn(
                "h-12 cursor-pointer bg-background px-2 font-mono text-xs outline-none last:col-span-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:last:col-span-1",
                other === index ? "bg-primary text-primary-foreground" : "hover:bg-accent",
              )}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="grid flex-1 gap-px bg-border sm:grid-cols-2" aria-live="polite">
          <Side title="The AI SDK">{part.sdk}</Side>
          <Side title="AgentWeave adds">{part.ours}</Side>
        </div>
        <pre className="min-h-52 overflow-x-auto border-t bg-muted/40 p-6 font-mono text-sm leading-relaxed">
          <code>{`import { ${part.name} } from "${part.from}";\n\n${part.code}`}</code>
        </pre>
        <a
          href={`${GITHUB_URL}/blob/master/${part.source}`}
          className="flex items-center justify-between gap-4 border-t px-6 py-4 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span>
            Shortened. See it in{" "}
            <span className="break-all font-mono text-xs">{part.source.split("/").at(-1)}</span>
          </span>
          <ArrowUpRightIcon aria-hidden="true" className="size-4 shrink-0" />
        </a>
      </div>
    </div>
  );
}

function Side({ title, children }: { title: string; children: string }) {
  return (
    <div className="flex min-h-40 flex-col gap-3 bg-background p-6">
      <h3 className="section-title text-sm">{title}</h3>
      <p className="text-lg leading-snug tracking-tight">{children}</p>
    </div>
  );
}

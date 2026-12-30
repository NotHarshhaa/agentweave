"use client";

import { Button } from "@agentweave/ui/components/button";
import { Logo } from "@agentweave/ui/components/logo";
import { MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { GITHUB_URL } from "@/lib/links";

const links = [
  { href: "#ai-sdk", label: "AI SDK" },
  { href: "#demo", label: "Demo" },
  { href: "#crash", label: "Crash test" },
  { href: "#workflows", label: "Workflows" },
  { href: "#features", label: "Features" },
  { href: "#architecture", label: "Architecture" },
  { href: "#quick-start", label: "Quick start" },
];

export function SiteHeader() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <header className="sticky top-0 z-20 border-b bg-background">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 md:px-8">
        <a href="#top" className="flex items-center gap-2.5 font-medium text-lg tracking-tight">
          <Logo className="size-7" /> AgentWeave
        </a>
        <nav aria-label="Main" className="hidden flex-1 gap-6 text-sm lg:flex">
          {links.map(({ href, label }) => (
            <a key={href} href={href} className="text-muted-foreground hover:text-foreground">
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Button
            size="icon"
            variant="ghost"
            aria-label="Switch theme"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          >
            <SunIcon className="dark:hidden" />
            <MoonIcon className="hidden dark:block" />
          </Button>
          <Button asChild variant="outline">
            <a href={GITHUB_URL}>GitHub</a>
          </Button>
        </div>
      </div>
    </header>
  );
}

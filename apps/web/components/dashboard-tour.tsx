"use client";

import { cn } from "@agentweave/ui/lib/utils";
import { ArrowLeftIcon, ArrowRightIcon, MaximizeIcon } from "lucide-react";
import { useState } from "react";
import {
  SCREENSHOT_HEIGHT,
  SCREENSHOT_WIDTH,
  screenshotGroups,
  screenshotPath,
  screenshots,
} from "@/lib/screenshots";

const arrow =
  "flex min-h-14 w-14 shrink-0 cursor-pointer items-center justify-center border-l outline-none transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** Screenshots of the dashboard, in the theme of the page. */
export function DashboardTour() {
  const [index, setIndex] = useState(0);
  const { id, label, text } = screenshots[index]!;
  const move = (by: number) =>
    setIndex((now) => (now + by + screenshots.length) % screenshots.length);

  return (
    <div className="border">
      <div className="grid gap-px border-b bg-border sm:grid-cols-2 lg:grid-cols-4">
        {screenshotGroups.map((group) => (
          <div key={group.label} className="flex flex-col gap-4 bg-background p-4 md:p-6">
            <h3 className="section-title">{group.label}</h3>
            <ul className="flex flex-wrap gap-1.5">
              {group.screens.map((screen) => (
                <li key={screen.id}>
                  <button
                    type="button"
                    aria-pressed={screen.id === id}
                    onClick={() => setIndex(screenshots.indexOf(screen))}
                    className={cn(
                      "cursor-pointer border px-2.5 py-1.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      screen.id === id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "hover:bg-accent",
                    )}
                  >
                    {screen.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="flex items-stretch border-b">
        <p
          aria-live="polite"
          className="flex flex-1 flex-col justify-center gap-0.5 px-4 py-3 md:px-6"
        >
          <span className="font-medium">{label}</span>
          <span className="text-muted-foreground text-sm">{text}</span>
        </p>
        <span className="hidden items-center px-4 text-muted-foreground text-sm tabular-nums sm:flex">
          {index + 1} / {screenshots.length}
        </span>
        <button
          type="button"
          aria-label="Previous screenshot"
          onClick={() => move(-1)}
          className={arrow}
        >
          <ArrowLeftIcon className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Next screenshot"
          onClick={() => move(1)}
          className={arrow}
        >
          <ArrowRightIcon className="size-4" />
        </button>
      </div>
      {(["light", "dark"] as const).map((theme) => (
        <a
          key={theme}
          href={screenshotPath(id, theme)}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open the screenshot "${label}" in full size`}
          className={cn(
            "group/shot relative outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            theme === "light" ? "block dark:hidden" : "hidden dark:block",
          )}
        >
          <img
            src={screenshotPath(id, theme)}
            alt={`The dashboard's page "${label}". ${text}`}
            width={SCREENSHOT_WIDTH}
            height={SCREENSHOT_HEIGHT}
            // The one for the other theme is hidden, and so never loaded.
            loading="lazy"
            className="h-auto w-full"
          />
          <span className="absolute right-2 bottom-2 flex size-8 sm:right-4 sm:bottom-4 sm:size-10 items-center justify-center border bg-background transition-colors group-hover/shot:bg-primary group-hover/shot:text-primary-foreground">
            <MaximizeIcon className="size-4" />
          </span>
        </a>
      ))}
    </div>
  );
}

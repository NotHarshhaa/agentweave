"use client";

import { Logo } from "@agentweave/ui/components/logo";
import { cn } from "@agentweave/ui/lib/utils";
import { ArrowRightIcon, MenuIcon, MoonIcon, SunIcon, XIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { GitHubLogo } from "@/components/github-logo";
import { GITHUB_URL } from "@/lib/links";
import { currentSection, sections } from "@/lib/sections";

const cell =
  "flex h-full cursor-pointer items-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const iconCell = cn(cell, "w-14 justify-center border-l hover:bg-accent [&_svg]:size-[1.125rem]");

const bar = sections.filter(({ menuOnly }) => !menuOnly);

/** Shows where on the page somebody is. On small screens the links are in a menu. */
export function SiteHeader() {
  const { resolvedTheme, setTheme } = useTheme();
  const progress = useRef<HTMLDivElement>(null);
  const current = useReading(progress);
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const wide = window.matchMedia("(min-width: 64rem)");
    const close = () => setOpen(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      menuButton.current?.focus();
    };
    document.body.style.overflow = "hidden";
    wide.addEventListener("change", close);
    window.addEventListener("keydown", escape);
    return () => {
      document.body.style.overflow = "";
      wide.removeEventListener("change", close);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <header
      className="sticky top-0 z-20 border-b bg-background"
      // Whoever tabs past the last link is back on the page.
      onBlur={({ currentTarget, relatedTarget }) => {
        if (relatedTarget && !currentTarget.contains(relatedTarget)) setOpen(false);
      }}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-stretch xl:border-x">
        <a
          href="#top"
          onClick={() => setOpen(false)}
          className={cn(cell, "group/logo gap-2.5 px-4 font-medium text-lg tracking-tight md:px-8")}
        >
          <Logo className="size-7 transition-transform duration-500 group-hover/logo:rotate-90" />
          AgentWeave
        </a>
        <nav aria-label="Main" className="hidden border-l lg:flex">
          {bar.map(({ id, label }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={id === current ? "location" : undefined}
              className={cn(
                cell,
                "relative whitespace-nowrap px-2.5 text-sm xl:px-4",
                id === current ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-x-2.5 top-0 h-1 origin-left bg-foreground transition-transform duration-300 xl:inset-x-4",
                  id === current ? "scale-x-100" : "scale-x-0",
                )}
              />
            </a>
          ))}
        </nav>
        <div className="ml-auto flex">
          <button
            type="button"
            aria-label="Switch theme"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            className={iconCell}
          >
            <SunIcon className="dark:hidden" />
            <MoonIcon className="hidden dark:block" />
          </button>
          <a href={GITHUB_URL} aria-label="AgentWeave on GitHub" className={iconCell}>
            <GitHubLogo />
          </a>
          <a
            href="#quick-start"
            className={cn(
              cell,
              "group/start hidden gap-2 bg-primary px-5 font-medium text-primary-foreground text-sm hover:bg-primary/85 focus-visible:ring-offset-2 sm:flex lg:hidden xl:flex",
            )}
          >
            Get started
            <ArrowRightIcon className="size-4 transition-transform group-hover/start:translate-x-1" />
          </a>
          <button
            ref={menuButton}
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={() => setOpen(!open)}
            className={cn(iconCell, "lg:hidden", open && "bg-accent")}
          >
            {open ? <XIcon /> : <MenuIcon />}
          </button>
        </div>
      </div>
      <div
        ref={progress}
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-foreground"
        style={{ transform: "scaleX(0)" }}
      />
      {open && (
        <nav
          id="site-menu"
          aria-label="Menu"
          className="absolute inset-x-0 top-full h-[calc(100dvh-4rem)] overflow-y-auto border-t bg-background lg:hidden"
        >
          <ol>
            {sections.map(({ id, label, text }, index) => (
              <li key={id} className="border-b">
                <a
                  href={`#${id}`}
                  aria-current={id === current ? "location" : undefined}
                  onClick={() => setOpen(false)}
                  className={cn(
                    cell,
                    "gap-5 px-4 py-4 md:px-6",
                    id === current ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                  )}
                >
                  <span className="w-6 text-sm tabular-nums opacity-60">0{index + 1}</span>
                  <span className="flex flex-1 flex-col gap-0.5">
                    <span className="text-2xl leading-tight tracking-tight">{label}</span>
                    <span className="text-sm opacity-70">{text}</span>
                  </span>
                  <ArrowRightIcon aria-hidden="true" className="size-5" />
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}
    </header>
  );
}

/** Finds the section that is being read, and draws how far down the page it is. */
function useReading(progress: RefObject<HTMLElement | null>) {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const { scrollHeight, clientHeight } = document.documentElement;
      const length = scrollHeight - clientHeight;
      const done = length > 0 ? Math.min(1, window.scrollY / length) : 0;
      if (progress.current) progress.current.style.transform = `scaleX(${done})`;
      const tops = sections.flatMap(({ id }) => {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        return top === undefined ? [] : [{ id, top }];
      });
      setCurrent(currentSection(tops, clientHeight * 0.4, length > 0 && done > 0.999));
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(read);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [progress]);
  return current;
}

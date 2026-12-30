import { Button } from "@agentweave/ui/components/button";
import {
  ActivityIcon,
  BlocksIcon,
  CheckIcon,
  LayoutDashboardIcon,
  PlugIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  UnplugIcon,
  WorkflowIcon,
  WrenchIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Command } from "@/components/command";
import { Demo } from "@/components/demo";
import { HeroGrid } from "@/components/hero-grid";
import { SiteHeader } from "@/components/site-header";
import { GITHUB_URL } from "@/lib/links";
import architectureDark from "../../../assets/architecture-dark.svg";
import architectureLight from "../../../assets/architecture-light.svg";

const features = [
  {
    icon: RefreshCwIcon,
    title: "Runs that survive a crash",
    text: "If a worker dies, another one continues from the last saved step. A tool that was interrupted is not run twice unless you allow it.",
  },
  {
    icon: ActivityIcon,
    title: "Every step, live",
    text: "Follow the text, tool calls, tokens and timing as they happen. Everything is stored in PostgreSQL, so you can review a run later.",
  },
  {
    icon: WrenchIcon,
    title: "Typed tools",
    text: "Write tools in TypeScript with a Zod schema. Input is checked before your code runs, and an agent only sees the tools you give it.",
  },
  {
    icon: UnplugIcon,
    title: "An HTTP API",
    text: "Start, stream and cancel agents from any application. Streams continue where they stopped after a lost connection.",
  },
  {
    icon: BlocksIcon,
    title: "Your choice of model",
    text: "Google Gemini, OpenAI, Anthropic, Vercel AI Gateway, or any OpenAI-compatible server, including a local one.",
  },
  {
    icon: LayoutDashboardIcon,
    title: "A dashboard for your team",
    text: "Build agents, try them in a playground and publish versions. Your keys and history stay on your own systems.",
  },
  {
    icon: WorkflowIcon,
    title: "Agents that work together",
    text: "Pass the answers of some agents on to others. Steps that do not depend on each other run at the same time.",
  },
  {
    icon: ShieldCheckIcon,
    title: "You have the last word",
    text: "Choose which tools run freely and which wait for a person. A waiting run survives restarts.",
  },
  {
    icon: PlugIcon,
    title: "MCP servers",
    text: "Add a server by its address, and give its tools to your agents. Each call needs approval unless you say otherwise.",
  },
];

const steps = [
  {
    title: "Get the code",
    text: "You need Node.js 22.12 or later, pnpm 12 and Docker.",
    command: `git clone ${GITHUB_URL}.git\ncd agentweave\npnpm install\ncp .env.example .env`,
  },
  {
    title: "Run your first agent",
    text: "Put your model provider's API key in .env first. The example uses Google Gemini.",
    command: 'docker compose up -d\npnpm db:migrate\npnpm example "What is 17.5% of 2340?"',
  },
  {
    title: "Open the dashboard",
    text: "Run each command in its own terminal. The last one prints a link with which you create your account.",
    command: "pnpm worker\npnpm api\npnpm dashboard\npnpm user invite admin",
  },
];

const built = [
  "Agent runtime and model providers",
  "Custom tools",
  "Execution history",
  "Crash recovery with background workers",
  "HTTP API and API keys",
  "Dashboard with user accounts",
  "Agent builder, playground and MCP servers",
  "Multi-agent workflows and human approval",
  "Conversations and semantic memory",
  "Evaluation datasets and regression tests",
  "Tracing, cost tracking and budgets",
  "Organizations, projects and audit logs",
];
const planned = ["Docker, Kubernetes and Vercel deployment"];

export default function HomePage() {
  return (
    <div id="top">
      <SiteHeader />
      <main>
        <section className="relative isolate overflow-hidden border-b">
          <HeroGrid />
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-6 px-4 py-24 text-center md:py-36">
            <h1 className="text-balance font-semibold text-5xl tracking-tighter md:text-7xl">
              Build and run AI agents in TypeScript
            </h1>
            <p className="max-w-xl text-balance text-lg text-muted-foreground">
              AgentWeave is an open-source platform built on the Vercel AI SDK. Watch every step
              live, keep a full history, and recover from crashes.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild size="lg">
                <a href="#demo">Watch the demo</a>
              </Button>
              <Button asChild size="lg" variant="outline">
                <a href={GITHUB_URL}>View on GitHub</a>
              </Button>
            </div>
            <p className="text-muted-foreground text-sm">
              Early development. MIT licensed, and runs on your own machine.
            </p>
          </div>
        </section>

        <Section
          id="demo"
          title="Watch an agent work"
          intro="These are real runs with Google Gemini, shown with the same components as the dashboard. Open a tool call to see what went in and out."
        >
          <Demo />
        </Section>

        <Section
          id="features"
          title="What works today"
          intro="A small, solid base for running agents. You can use all of this now."
        >
          <ul className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex flex-col gap-3 bg-background p-6">
                <Icon aria-hidden="true" className="size-5" />
                <h3 className="font-medium">{title}</h3>
                <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          id="architecture"
          title="Where it is going"
          intro="This is the planned architecture, not what you can run today. The runtime, worker, HTTP API, tools, memory, evaluation, governance, tracing, storage and dashboard are built. The other parts are still to come."
        >
          <div className="overflow-x-auto rounded-xl border p-4 md:p-8">
            {[
              { image: architectureLight as { src: string }, className: "dark:hidden" },
              { image: architectureDark as { src: string }, className: "hidden dark:block" },
            ].map(({ image, className }) => (
              // A vector image gains nothing from Next.js's image component.
              <img
                key={className}
                src={image.src}
                width={1220}
                height={850}
                loading="lazy"
                alt="Users reach the dashboard and API in the control plane, which starts agents in the execution plane. Both use the data layer, and the execution plane calls model providers."
                className={`h-auto w-full min-w-[44rem] ${className}`}
              />
            ))}
          </div>
          <div className="grid gap-8 md:grid-cols-2">
            <Checklist title="Built" items={built} done />
            <Checklist title="Planned" items={planned} />
          </div>
        </Section>

        <Section
          id="quick-start"
          title="Run it on your machine"
          intro="Three steps from a clone to your first agent."
        >
          <ol className="flex flex-col gap-10">
            {steps.map(({ title, text, command }, index) => (
              <li
                key={title}
                className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:gap-10"
              >
                <div className="flex flex-col gap-2">
                  <h3 className="font-medium">
                    <span className="text-muted-foreground tabular-nums">{index + 1}.</span> {title}
                  </h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
                </div>
                <Command label={title}>{command}</Command>
              </li>
            ))}
          </ol>
        </Section>
      </main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-4 px-4 py-8 text-muted-foreground text-sm md:px-8">
          <p>AgentWeave is open source under the MIT License.</p>
          <nav aria-label="Footer" className="flex gap-6">
            <a href={GITHUB_URL} className="hover:text-foreground">
              GitHub
            </a>
            <a href={`${GITHUB_URL}/issues`} className="hover:text-foreground">
              Issues
            </a>
            <a href={`${GITHUB_URL}/blob/master/CHANGELOG.md`} className="hover:text-foreground">
              Changelog
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function Section(props: { id: string; title: string; intro: string; children: ReactNode }) {
  const { id, title, intro, children } = props;
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="mx-auto flex max-w-6xl scroll-mt-16 flex-col gap-10 px-4 py-20 md:px-8 md:py-28"
    >
      <div className="flex max-w-2xl flex-col gap-3">
        <h2
          id={`${id}-title`}
          className="text-balance font-semibold text-3xl tracking-tight md:text-4xl"
        >
          {title}
        </h2>
        <p className="text-muted-foreground leading-relaxed">{intro}</p>
      </div>
      {children}
    </section>
  );
}

function Checklist({ title, items, done }: { title: string; items: string[]; done?: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <h3 className="font-medium">{title}</h3>
      <ul className="flex flex-col gap-2.5 text-sm">
        {items.map((item) => (
          <li key={item} className="flex items-center gap-3">
            {done ? (
              <CheckIcon aria-hidden="true" className="size-4 text-emerald-600" />
            ) : (
              <span aria-hidden="true" className="mx-1 size-2 rounded-full border" />
            )}
            <span className={done ? "" : "text-muted-foreground"}>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

import { Button } from "@agentweave/ui/components/button";
import { ArrowRightIcon, CheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ArchitectureMap } from "@/components/architecture-map";
import { CapabilityExplorer } from "@/components/capability-explorer";
import { Command } from "@/components/command";
import { CrashLab } from "@/components/crash-lab";
import { DashboardTour } from "@/components/dashboard-tour";
import { Demo } from "@/components/demo";
import { DotIcon } from "@/components/dot-icon";
import type { DotIconName } from "@/components/dot-icon";
import { DotWord } from "@/components/dot-word";
import { HeroShapes } from "@/components/hero-shapes";
import { ProviderLogo } from "@/components/provider-logo";
import type { ProviderName } from "@/components/provider-logo";
import { SdkShowcase } from "@/components/sdk-showcase";
import { SiteHeader } from "@/components/site-header";
import { VercelLogo } from "@/components/vercel-logo";
import { WorkflowLab } from "@/components/workflow-lab";
import { capabilities } from "@/lib/capabilities";
import { AI_SDK_URL, GITHUB_URL } from "@/lib/links";

const features: { icon: DotIconName; title: string; text: string }[] = [
  {
    icon: "recover",
    title: "Runs that survive a crash",
    text: "If a worker dies, another one continues from the last saved step. A tool that was interrupted is not run twice unless you allow it.",
  },
  {
    icon: "live",
    title: "Every step, live",
    text: "Follow the text, tool calls, tokens and timing as they happen. Everything is stored in PostgreSQL, so you can review a run later.",
  },
  {
    icon: "tool",
    title: "Typed tools",
    text: "Write tools in TypeScript with a Zod schema. Input is checked before your code runs, and an agent only sees the tools you give it.",
  },
  {
    icon: "api",
    title: "An HTTP API",
    text: "Start, stream and cancel agents from any application. Streams continue where they stopped after a lost connection.",
  },
  {
    icon: "model",
    title: "Your choice of model",
    text: "Google Gemini, OpenAI, Anthropic, Vercel AI Gateway, or any OpenAI-compatible server, including a local one.",
  },
  {
    icon: "dashboard",
    title: "A dashboard for your team",
    text: "Build agents, try them in a playground and publish versions. Your keys and history stay on your own systems.",
  },
  {
    icon: "team",
    title: "Agents that work together",
    text: "Pass the answers of some agents on to others. Steps that do not depend on each other run at the same time.",
  },
  {
    icon: "approve",
    title: "You have the last word",
    text: "Choose which tools run freely and which wait for a person. A waiting run survives restarts.",
  },
  {
    icon: "plug",
    title: "MCP servers",
    text: "Add a server by its address, and give its tools to your agents. Each call needs approval unless you say otherwise.",
  },
];

const worksWith: { logo: ProviderName; name: string }[] = [
  { logo: "vercel", name: "Vercel AI Gateway" },
  { logo: "gemini", name: "Google Gemini" },
  { logo: "openai", name: "OpenAI" },
  { logo: "anthropic", name: "Anthropic" },
  { logo: "mcp", name: "MCP" },
  { logo: "postgresql", name: "PostgreSQL" },
  { logo: "opentelemetry", name: "OpenTelemetry" },
];

const builtCount = capabilities.flatMap(({ built }) => built).length;
const plannedCount = capabilities.flatMap(({ planned }) => planned).length;

const steps = [
  {
    title: "Get the code",
    text: "You need Git and Docker. Then put your model provider's API key in .env. The settings are for Google Gemini, and can be changed there.",
    command: `git clone ${GITHUB_URL}.git\ncd agentweave\ncp .env.example .env`,
  },
  {
    title: "Start the platform",
    text: "Starts the database, the worker, the API and the dashboard. The first time takes several minutes, because it builds them.",
    command: "docker compose --profile platform up -d",
  },
  {
    title: "Open the dashboard",
    text: "This prints a link with which you create your account. Then run the built-in assistant, or build your own agent.",
    command: "docker compose exec api user invite admin",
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
  "Docker Compose deployment",
];
const planned = ["Kubernetes and Vercel deployment"];

export default function HomePage() {
  return (
    <div id="top">
      <SiteHeader />
      <main>
        <section className="border-b">
          <div className="mx-auto grid max-w-7xl lg:grid-cols-2 xl:border-x">
            <div className="flex flex-col justify-between gap-14 px-4 py-14 md:px-8 lg:py-20">
              <div className="flex flex-col items-start gap-8">
                <a
                  href="#ai-sdk"
                  className="flex items-center gap-2.5 border px-3 py-2 text-sm hover:bg-accent"
                >
                  <VercelLogo className="w-3.5" /> Built on the Vercel AI SDK
                </a>
                <h1 className="display-title xl:text-8xl">Build and run AI agents in TypeScript</h1>
              </div>
              <div className="flex flex-col gap-8">
                <p className="max-w-xl text-lg text-muted-foreground">
                  An open-source platform for AI agents. Watch every step live, keep a full history,
                  and recover from crashes.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button asChild size="lg" className="h-12">
                    <a href="#demo">
                      Watch the demo <ArrowRightIcon />
                    </a>
                  </Button>
                  <Button asChild size="lg" variant="outline" className="h-12">
                    <a href={GITHUB_URL}>View on GitHub</a>
                  </Button>
                </div>
                <p className="text-muted-foreground text-sm">
                  Early development. MIT licensed, and runs on your own machine.
                </p>
              </div>
            </div>
            <HeroShapes />
          </div>
        </section>
        <section aria-label="Works with" className="border-b">
          <ul className="mx-auto grid max-w-7xl grid-cols-2 gap-px bg-border sm:grid-cols-4 lg:grid-cols-7 xl:border-x">
            {worksWith.map(({ logo, name }) => (
              <li
                key={name}
                className="flex flex-col items-center gap-3 bg-background px-2 py-7 text-center text-sm transition-colors last:col-span-2 hover:bg-primary hover:text-primary-foreground lg:last:col-span-1"
              >
                <ProviderLogo name={logo} className="size-7" />
                {name}
              </li>
            ))}
          </ul>
        </section>

        <Section
          id="ai-sdk"
          title="Built on the Vercel AI SDK"
          intro="The AI SDK talks to the models. AgentWeave adds what it takes to run agents day after day: saved steps, workers, approvals and a dashboard."
        >
          <SdkShowcase />
        </Section>

        <Section
          id="demo"
          title="Watch an agent work"
          intro="These are real runs with Google Gemini, shown with the same components as the dashboard. Open a tool call to see what went in and out."
        >
          <Demo />
        </Section>

        <Section
          id="dashboard"
          title="See the dashboard"
          intro="This is what you get when you run it. The shop, its people and all numbers in these screenshots are made up."
        >
          <DashboardTour />
        </Section>

        <Section
          id="crash"
          title="Go on, kill the worker"
          intro="Every finished step is saved. When a worker dies, another one continues from there. This is a simulation, and faster than the real thing: in our crash test, recovery took 25 to 58 seconds."
        >
          <CrashLab />
        </Section>

        <Section
          id="workflows"
          title="Agents that work together"
          intro="Choose how the work flows. In the last example, the decision is yours. These are simplified drawings, not real runs."
        >
          <WorkflowLab />
        </Section>

        <Section
          id="capabilities"
          title="Core capabilities"
          intro={`Ten areas, from the first draft of an agent to running it every day. ${builtCount} of ${builtCount + plannedCount} parts work today, and the others are marked as planned.`}
        >
          <CapabilityExplorer />
        </Section>

        <Section
          id="features"
          title="What works today"
          intro="A small, solid base for running agents. You can use all of this now."
        >
          <ul className="grid gap-px border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon, title, text }) => (
              <li key={title} className="group/dots flex flex-col gap-4 bg-background p-6 md:p-8">
                <DotIcon name={icon} />
                <h3 className="mt-6 text-2xl tracking-tight">{title}</h3>
                <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          id="architecture"
          title="Where it is going"
          intro="This is the target design. Object storage is still to come, and everything else works today. Pick a part to see what it does, or follow a request."
        >
          <ArchitectureMap />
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
                className="border-t pt-6 grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:gap-10"
              >
                <div className="flex flex-col gap-2">
                  <h3 className="flex flex-col gap-3 text-2xl tracking-tight">
                    <span className="text-6xl leading-none tracking-tighter tabular-nums">
                      0{index + 1}
                    </span>
                    {title}
                  </h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
                </div>
                <Command label={title}>{command}</Command>
              </li>
            ))}
          </ol>
        </Section>
      </main>
      <footer>
        <DotWord />
        <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-4 px-4 py-8 text-muted-foreground text-sm md:px-8">
          <p className="max-w-2xl">
            AgentWeave is open source under the MIT License. It is an independent project, not made
            or endorsed by Vercel. Vercel and its logo are trademarks of Vercel, Inc. The other
            logos belong to their owners.
          </p>
          <nav aria-label="Footer" className="flex gap-6">
            <a href={AI_SDK_URL} className="hover:text-foreground">
              AI SDK
            </a>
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
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-16 border-b">
      <div className="mx-auto flex max-w-7xl flex-col gap-12 px-4 py-20 md:px-8 md:py-28">
        <div className="grid gap-6 lg:grid-cols-[3fr_2fr] lg:items-end lg:gap-16">
          <h2
            id={`${id}-title`}
            className="text-balance font-medium text-4xl leading-none tracking-[-0.04em] md:text-6xl"
          >
            {title}
          </h2>
          <p className="text-muted-foreground leading-relaxed">{intro}</p>
        </div>
        {children}
      </div>
    </section>
  );
}

function Checklist({ title, items, done }: { title: string; items: string[]; done?: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <h3 className="section-title">{title}</h3>
      <ul className="flex flex-col gap-2.5 text-sm">
        {items.map((item) => (
          <li key={item} className="flex items-center gap-3">
            {done ? (
              <CheckIcon aria-hidden="true" className="size-4" />
            ) : (
              <span aria-hidden="true" className="mx-1 size-2 border border-foreground" />
            )}
            <span className={done ? "" : "text-muted-foreground"}>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

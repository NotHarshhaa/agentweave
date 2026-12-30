"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/confirm-button";
import { Field } from "@/components/field";
import { PageHeader } from "@/components/page";
import { Playground } from "@/components/playground";
import { Badge } from "@agentweave/ui/components/badge";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@agentweave/ui/components/select";
import { Textarea } from "@agentweave/ui/components/textarea";
import { toDefinition, toForm, toSlug } from "@/lib/agent-form";
import type { AgentFormValues } from "@/lib/agent-form";
import { send } from "@/lib/client";
import type { AgentVersion, ManagedAgent, ToolSummary } from "@/lib/types";
import { useAction } from "@/lib/use-action";

interface AgentEditorProps {
  initial: AgentFormValues;
  /** Null for a new agent. */
  agent: ManagedAgent | null;
  versions: AgentVersion[];
  tools: ToolSummary[];
  providers: string[];
}

const permissionLabels = {
  allow: "Runs without asking",
  ask: "Needs approval",
  deny: "Not allowed",
} as const;

export function AgentEditor({ initial, agent, versions, tools, providers }: AgentEditorProps) {
  const router = useRouter();
  const { busy, act } = useAction();
  const [values, setValues] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [ownId, setOwnId] = useState(false);
  const unsaved = JSON.stringify(values) !== JSON.stringify(saved);
  const unpublished =
    agent !== null && JSON.stringify(agent.draft) !== JSON.stringify(agent.published?.definition);
  const path = `/agents/${encodeURIComponent(values.id)}`;

  const set = (changes: Partial<AgentFormValues>) => setValues({ ...values, ...changes });
  const input = (name: Exclude<keyof AgentFormValues, "tools">) => ({
    id: `agent-${name}`,
    value: values[name],
    onChange: (event: { target: { value: string } }) => set({ [name]: event.target.value }),
  });
  const save = async () => {
    if (!agent) {
      await send("POST", "/agents", toDefinition(values));
    } else if (unsaved) {
      await send("PUT", `${path}/draft`, toDefinition(values));
    }
    setSaved(values);
  };
  const create = () =>
    act(async () => {
      await save();
      router.push(`${path}/edit`);
    });

  // Tools that were removed stay visible, because the agent cannot run until they are taken off.
  const known = new Set(tools.map(({ name }) => name));
  const gone = Object.keys(values.tools).filter((name) => !known.has(name));

  return (
    <>
      <PageHeader title={agent ? `Edit ${agent.draft.name}` : "New agent"}>
        {agent && (
          <Badge variant="outline" className="hidden font-normal sm:inline-flex">
            {unsaved
              ? "Not saved"
              : !agent.published
                ? "Not published"
                : unpublished
                  ? `Version ${agent.published.version}, with a newer draft`
                  : `Version ${agent.published.version}`}
          </Badge>
        )}
        {agent ? (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !unsaved}
              onClick={() => void act(save)}
            >
              Save draft
            </Button>
            <Button
              size="sm"
              disabled={busy || (!unsaved && !unpublished)}
              onClick={() =>
                void act(async () => {
                  await save();
                  await send("POST", `${path}/publish`);
                }).then((ok) => ok && toast.success("Published"))
              }
            >
              Publish
            </Button>
          </>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => void create()}>
            Create draft
          </Button>
        )}
      </PageHeader>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-8 md:px-8 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="agent-name">
                <Input
                  {...input("name")}
                  placeholder="Research agent"
                  onChange={({ target }) =>
                    set({
                      name: target.value,
                      ...(!agent && !ownId && { id: toSlug(target.value) }),
                    })
                  }
                />
              </Field>
              <Field
                label="Id"
                htmlFor="agent-id"
                hint={agent ? "Cannot change" : "Used in the API. Cannot change later."}
              >
                <Input
                  {...input("id")}
                  className="font-mono"
                  disabled={agent !== null}
                  placeholder="research-agent"
                  onChange={({ target }) => {
                    setOwnId(target.value !== "");
                    set({ id: target.value });
                  }}
                />
              </Field>
            </div>
            <Field label="Description (optional)" htmlFor="agent-description">
              <Input {...input("description")} placeholder="What it is for" />
            </Field>
            <Field label="Instructions" htmlFor="agent-instructions">
              <Textarea
                {...input("instructions")}
                className="min-h-48"
                placeholder="You are a careful researcher. Always name your sources."
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Provider" htmlFor="agent-provider">
                <Select value={values.provider} onValueChange={(provider) => set({ provider })}>
                  <SelectTrigger id="agent-provider" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {providers.map((provider) => (
                      <SelectItem key={provider} value={provider}>
                        {provider}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Model" htmlFor="agent-modelId">
                <Input {...input("modelId")} className="font-mono" />
              </Field>
              <Field label="Step limit" htmlFor="agent-maxSteps" hint="Model calls in one run">
                <Input {...input("maxSteps")} type="number" min={1} max={100} />
              </Field>
              <Field
                label="Time limit in seconds"
                htmlFor="agent-timeoutSeconds"
                hint="Without the time spent waiting for approval"
              >
                <Input {...input("timeoutSeconds")} type="number" min={1} max={3600} />
              </Field>
              <Field label="Temperature (optional)" htmlFor="agent-temperature">
                <Input {...input("temperature")} type="number" min={0} step={0.1} />
              </Field>
              <Field label="Output token limit (optional)" htmlFor="agent-maxOutputTokens">
                <Input {...input("maxOutputTokens")} type="number" min={1} />
              </Field>
            </div>
            <fieldset className="flex min-w-0 flex-col gap-3">
              <legend className="mb-2 font-medium text-sm">Tools</legend>
              {[
                ...gone.map((name) => ({
                  name,
                  description: "No longer available. Take it off to run the agent.",
                  permission: "allow" as const,
                })),
                ...tools,
              ].map(({ name, description, permission }) => {
                const chosen = values.tools[name];
                const { [name]: _removed, ...others } = values.tools;
                return (
                  <div
                    key={name}
                    className="flex flex-wrap items-start gap-3 rounded-lg border p-3"
                  >
                    <label className="flex min-w-0 flex-[1_1_16rem] gap-3">
                      <input
                        type="checkbox"
                        className="mt-1 size-4 shrink-0 accent-primary"
                        checked={chosen !== undefined}
                        onChange={({ target }) =>
                          set({ tools: target.checked ? { ...others, [name]: "default" } : others })
                        }
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="break-all font-mono text-sm">{name}</span>
                        <span className="line-clamp-2 text-muted-foreground text-xs">
                          {description}
                        </span>
                      </span>
                    </label>
                    {chosen !== undefined && (
                      <Select
                        value={chosen}
                        onValueChange={(value) =>
                          set({ tools: { ...values.tools, [name]: value as typeof chosen } })
                        }
                      >
                        <SelectTrigger size="sm" aria-label={`Permission for ${name}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="default">
                            Default ({permissionLabels[permission].toLowerCase()})
                          </SelectItem>
                          <SelectItem value="allow">{permissionLabels.allow}</SelectItem>
                          <SelectItem value="ask">{permissionLabels.ask}</SelectItem>
                          <SelectItem value="deny">{permissionLabels.deny}</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                );
              })}
            </fieldset>
            {agent && (
              <>
                <VersionList
                  versions={versions}
                  publishedVersion={agent.published?.version ?? null}
                  onRestore={(definition) => {
                    setValues(toForm(definition));
                    toast("Loaded into the editor. Publish it to use it.");
                  }}
                />
                <div>
                  <ConfirmButton
                    label="Delete agent"
                    title={`Delete ${agent.draft.name}?`}
                    text="Nobody can start it any more. Its past runs stay."
                    disabled={busy}
                    onConfirm={() =>
                      act(async () => {
                        await send("DELETE", path);
                        router.push("/agents");
                      })
                    }
                  />
                </div>
              </>
            )}
          </div>
          {agent ? (
            <Playground
              start={async (prompt) => {
                await save();
                const body = { input: { prompt } };
                return (await send<{ executionId: string }>("POST", `${path}/playground`, body))
                  .executionId;
              }}
            />
          ) : (
            <p className="h-fit rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
              Create the draft to try it out here. Nobody else can use it until you publish it.
            </p>
          )}
        </div>
      </main>
    </>
  );
}

function VersionList({
  versions,
  publishedVersion,
  onRestore,
}: {
  versions: AgentVersion[];
  publishedVersion: number | null;
  onRestore: (definition: AgentVersion["definition"]) => void;
}) {
  if (versions.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium text-sm">Versions</h2>
      <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border">
        {versions.map(({ version, definition }) => (
          <li key={version} className="flex items-center gap-3 px-3 py-2 text-sm">
            <span className="shrink-0">Version {version}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">
              {version === publishedVersion ? "Published" : definition.instructions}
            </span>
            <Button size="sm" variant="ghost" onClick={() => onRestore(definition)}>
              Load
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

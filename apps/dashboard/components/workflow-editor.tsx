"use client";

import { workflowDefinitionSchema } from "@agentweave/agent-core";
import type { WorkflowDefinition } from "@agentweave/agent-core";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { Field } from "@/components/field";
import { PageBody, PageHeader } from "@/components/page";
import { WorkflowSteps } from "@/components/workflow-steps";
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
import { toSlug } from "@/lib/agent-form";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

interface WorkflowEditorProps {
  /** Null for a new workflow. */
  workflow: WorkflowDefinition | null;
  agents: { id: string; name: string }[];
}

interface EditedStep {
  /** Stays the same while the id is edited. */
  key: number;
  id: string;
  agent: string;
  prompt: string;
  after: string[];
}

export function WorkflowEditor({ workflow, agents }: WorkflowEditorProps) {
  const router = useRouter();
  const { busy, act } = useAction();
  const [name, setName] = useState(workflow?.name ?? "");
  const [id, setId] = useState(workflow?.id ?? "");
  const [ownId, setOwnId] = useState(workflow !== null);
  const [description, setDescription] = useState(workflow?.description ?? "");
  const firstAgent = agents[0]?.id ?? "";
  const [steps, setSteps] = useState<EditedStep[]>(
    (workflow?.steps ?? [{ id: "first", agent: firstAgent, prompt: "{{input}}", after: [] }]).map(
      (step, key) => ({ ...step, key }),
    ),
  );

  const change = (key: number, changes: Partial<EditedStep>) =>
    setSteps(steps.map((step) => (step.key === key ? { ...step, ...changes } : step)));
  const add = () => {
    const key = Math.max(-1, ...steps.map((step) => step.key)) + 1;
    const previous = steps.at(-1);
    const prompt = previous ? `{{steps.${previous.id}}}` : "{{input}}";
    setSteps([...steps, { key, id: `step-${key + 1}`, agent: firstAgent, prompt, after: [] }]);
  };

  const definition = {
    id: id.trim(),
    name: name.trim(),
    ...(description.trim() && { description: description.trim() }),
    steps: steps.map(({ key: _key, ...step }) => step),
  };
  const parsed = workflowDefinitionSchema.safeParse(definition);
  const stepProblem = parsed.error?.issues.find(({ path }) => path[0] === "steps")?.message;
  const path = `/workflows/${encodeURIComponent(id)}`;

  return (
    <>
      <PageHeader title={workflow ? `Edit ${workflow.name}` : "New workflow"}>
        <Button
          size="sm"
          disabled={busy || !parsed.success}
          onClick={() =>
            void act(async () => {
              await send(workflow ? "PUT" : "POST", workflow ? path : "/workflows", definition);
              router.push(path);
            })
          }
        >
          Save
        </Button>
      </PageHeader>
      <PageBody>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="workflow-name">
            <Input
              id="workflow-name"
              value={name}
              placeholder="Write a report"
              onChange={({ target }) => {
                setName(target.value);
                if (!ownId) setId(toSlug(target.value));
              }}
            />
          </Field>
          <Field label="Id" htmlFor="workflow-id" hint={workflow ? "Cannot change" : undefined}>
            <Input
              id="workflow-id"
              value={id}
              className="font-mono"
              disabled={workflow !== null}
              placeholder="write-a-report"
              onChange={({ target }) => {
                setOwnId(target.value !== "");
                setId(target.value);
              }}
            />
          </Field>
        </div>
        <Field label="Description (optional)" htmlFor="workflow-description">
          <Input
            id="workflow-description"
            value={description}
            onChange={({ target }) => setDescription(target.value)}
          />
        </Field>
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="section-title">Steps</h2>
            <p className="text-muted-foreground text-sm">
              In a prompt, <Code>{"{{input}}"}</Code> is what the workflow is started with, and{" "}
              <Code>{"{{steps.first}}"}</Code> is the answer of the step called “first”. A step
              waits for the steps that it uses. The others run at the same time.
            </p>
          </div>
          {steps.map((step) => (
            <div key={step.key} className="flex flex-col gap-4 rounded-lg border p-4">
              <div className="flex items-end gap-3">
                <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
                  <Field label="Step id" htmlFor={`step-${step.key}-id`}>
                    <Input
                      id={`step-${step.key}-id`}
                      value={step.id}
                      className="font-mono"
                      onChange={({ target }) => change(step.key, { id: target.value })}
                    />
                  </Field>
                  <Field label="Agent" htmlFor={`step-${step.key}-agent`}>
                    <Select
                      value={step.agent}
                      onValueChange={(agent) => change(step.key, { agent })}
                    >
                      <SelectTrigger id={`step-${step.key}-agent`} className="w-full">
                        <SelectValue placeholder="Choose an agent" />
                      </SelectTrigger>
                      <SelectContent>
                        {agents.map((agent) => (
                          <SelectItem key={agent.id} value={agent.id}>
                            {agent.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove step ${step.id}`}
                  disabled={steps.length === 1}
                  onClick={() => setSteps(steps.filter(({ key }) => key !== step.key))}
                >
                  <Trash2Icon />
                </Button>
              </div>
              <Field label="Prompt" htmlFor={`step-${step.key}-prompt`}>
                <Textarea
                  id={`step-${step.key}-prompt`}
                  value={step.prompt}
                  onChange={({ target }) => change(step.key, { prompt: target.value })}
                />
              </Field>
            </div>
          ))}
          <div>
            <Button size="sm" variant="outline" disabled={steps.length >= 20} onClick={add}>
              <PlusIcon /> Add step
            </Button>
          </div>
        </section>
        <section className="flex flex-col gap-3">
          <h2 className="section-title">Order</h2>
          {stepProblem ? (
            <p role="alert" className="border-destructive border-l-2 pl-3 font-medium text-sm">
              {stepProblem}
            </p>
          ) : (
            <WorkflowSteps
              steps={definition.steps}
              render={(step) => (
                <p className="truncate text-center text-sm">
                  <span className="font-mono">{step.id}</span>{" "}
                  <span className="text-muted-foreground">
                    {agents.find((agent) => agent.id === step.agent)?.name ?? step.agent}
                  </span>
                </p>
              )}
            />
          )}
        </section>
        {workflow && (
          <div>
            <ConfirmButton
              label="Delete workflow"
              title={`Delete ${workflow.name}?`}
              text="Nobody can start it any more. Its past runs stay."
              disabled={busy}
              onConfirm={() =>
                act(async () => {
                  await send("DELETE", path);
                  router.push("/workflows");
                })
              }
            />
          </div>
        )}
      </PageBody>
    </>
  );
}

function Code({ children }: { children: string }) {
  return <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>;
}

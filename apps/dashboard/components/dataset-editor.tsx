"use client";

import { datasetSchema } from "@agentweave/agent-core";
import type { Dataset, EvaluationCase, EvaluationCheck } from "@agentweave/agent-core";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { Field } from "@/components/field";
import { ModelFields } from "@/components/model-fields";
import { PageBody, PageHeader } from "@/components/page";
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
import { checkLabels, toCheck, valueOf } from "@/lib/checks";
import type { CheckType } from "@/lib/checks";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

interface DatasetEditorProps {
  /** Null for a new dataset. */
  dataset: Dataset | null;
  providers: string[];
  tools: string[];
}

/** The key stays the same while the id is edited. */
type EditedCase = EvaluationCase & { key: number };

const newCase = (key: number): EditedCase => ({
  key,
  id: `case-${key + 1}`,
  input: { prompt: "" },
  checks: [{ type: "contains", value: "" }],
});

export function DatasetEditor({ dataset, providers, tools }: DatasetEditorProps) {
  const router = useRouter();
  const { busy, act } = useAction();
  const [name, setName] = useState(dataset?.name ?? "");
  const [id, setId] = useState(dataset?.id ?? "");
  const [ownId, setOwnId] = useState(dataset !== null);
  const [description, setDescription] = useState(dataset?.description ?? "");
  const [judge, setJudge] = useState(
    dataset?.judge ?? { provider: providers[0] ?? "", modelId: "" },
  );
  const [cases, setCases] = useState<EditedCase[]>(
    dataset?.cases.map((item, key) => ({ ...item, key })) ?? [newCase(0)],
  );

  const change = (key: number, changes: Partial<EvaluationCase>) =>
    setCases(cases.map((item) => (item.key === key ? { ...item, ...changes } : item)));
  const judged = cases.some(({ checks }) => checks.some(({ type }) => type === "judge"));
  const definition = {
    id: id.trim(),
    name: name.trim(),
    ...(description.trim() && { description: description.trim() }),
    ...(judged && judge.modelId.trim() && { judge }),
    cases: cases.map(({ key: _key, ...item }) => item),
  };
  const parsed = datasetSchema.safeParse(definition);
  // Not about fields that are still empty: that is easy to see.
  const problem = parsed.error?.issues.find(({ code }) => code !== "too_small")?.message;
  const path = `/datasets/${encodeURIComponent(id)}`;

  return (
    <>
      <PageHeader title={dataset ? `Edit ${dataset.name}` : "New dataset"}>
        <Button
          size="sm"
          disabled={busy || !parsed.success}
          onClick={() =>
            void act(async () => {
              await send(dataset ? "PUT" : "POST", dataset ? path : "/datasets", definition);
              router.push(path);
            })
          }
        >
          Save
        </Button>
      </PageHeader>
      <PageBody>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="dataset-name">
            <Input
              id="dataset-name"
              value={name}
              placeholder="Support questions"
              onChange={({ target }) => {
                setName(target.value);
                if (!ownId) setId(toSlug(target.value));
              }}
            />
          </Field>
          <Field label="Id" htmlFor="dataset-id" hint={dataset ? "Cannot change" : undefined}>
            <Input
              id="dataset-id"
              value={id}
              className="font-mono"
              disabled={dataset !== null}
              placeholder="support-questions"
              onChange={({ target }) => {
                setOwnId(target.value !== "");
                setId(target.value);
              }}
            />
          </Field>
        </div>
        <Field label="Description (optional)" htmlFor="dataset-description">
          <Input
            id="dataset-description"
            value={description}
            onChange={({ target }) => setDescription(target.value)}
          />
        </Field>
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="section-title">Cases</h2>
            <p className="text-muted-foreground text-sm">
              A case passes if all of its checks do. Upper and lower case make no difference.
            </p>
          </div>
          {cases.map((item) => (
            <CaseFields
              key={item.key}
              item={item}
              removable={cases.length > 1}
              onChange={(changes) => change(item.key, changes)}
              onRemove={() => setCases(cases.filter(({ key }) => key !== item.key))}
            />
          ))}
          <datalist id="dataset-tools">
            {tools.map((tool) => (
              <option key={tool} value={tool} />
            ))}
          </datalist>
          <div>
            <Button
              size="sm"
              variant="outline"
              disabled={cases.length >= 200}
              onClick={() =>
                setCases([...cases, newCase(Math.max(...cases.map(({ key }) => key)) + 1)])
              }
            >
              <PlusIcon /> Add case
            </Button>
          </div>
        </section>
        {judged && (
          <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
            <ModelFields
              id="dataset-judge"
              label="Judge model"
              hint="Decides about the checks that need a judge"
              providers={providers}
              value={judge}
              onChange={(value) => setJudge({ ...judge, ...value })}
            />
          </div>
        )}
        {problem && (
          <p role="alert" className="border-destructive border-l-2 pl-3 font-medium text-sm">
            {problem}
          </p>
        )}
        {dataset && (
          <div>
            <ConfirmButton
              label="Delete dataset"
              title={`Delete ${dataset.name}?`}
              text="Nobody can test agents with it any more."
              disabled={busy}
              onConfirm={() =>
                act(async () => {
                  await send("DELETE", path);
                  router.push("/datasets");
                })
              }
            />
          </div>
        )}
      </PageBody>
    </>
  );
}

function CaseFields({
  item: { key, id, input, checks },
  removable,
  onChange,
  onRemove,
}: {
  item: EditedCase;
  removable: boolean;
  onChange: (changes: Partial<EvaluationCase>) => void;
  onRemove: () => void;
}) {
  const setCheck = (index: number, check: EvaluationCheck) =>
    onChange({ checks: checks.with(index, check) });
  return (
    <div className="flex flex-col gap-4 rounded-lg border p-4">
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1 sm:max-w-sm">
          <Field label="Case id" htmlFor={`case-${key}-id`}>
            <Input
              id={`case-${key}-id`}
              value={id}
              className="font-mono"
              onChange={({ target }) => onChange({ id: target.value })}
            />
          </Field>
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          className="ml-auto"
          aria-label={`Remove case ${id}`}
          disabled={!removable}
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
      <Field label="Prompt" htmlFor={`case-${key}-prompt`}>
        <Textarea
          id={`case-${key}-prompt`}
          value={input.prompt}
          placeholder="What the agent is asked"
          // Keeps the history, which only the API can set.
          onChange={({ target }) => onChange({ input: { ...input, prompt: target.value } })}
        />
      </Field>
      <div className="flex flex-col gap-2">
        <h3 className="section-title">Checks</h3>
        {checks.map((check, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <Select
              value={check.type}
              onValueChange={(type) => setCheck(index, toCheck(type as CheckType, valueOf(check)))}
            >
              <SelectTrigger aria-label="Kind of check" className="w-full sm:w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(checkLabels).map(([type, label]) => (
                  <SelectItem key={type} value={type}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              aria-label={checkLabels[check.type]}
              className="min-w-0 flex-1"
              value={valueOf(check)}
              placeholder={check.type === "judge" ? "the answer is polite" : undefined}
              {...("tool" in check && { list: "dataset-tools" })}
              onChange={({ target }) => setCheck(index, toCheck(check.type, target.value))}
            />
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Remove check"
              disabled={checks.length === 1}
              onClick={() => onChange({ checks: checks.toSpliced(index, 1) })}
            >
              <Trash2Icon />
            </Button>
          </div>
        ))}
        <div>
          <Button
            size="sm"
            variant="ghost"
            disabled={checks.length >= 20}
            onClick={() => onChange({ checks: [...checks, { type: "contains", value: "" }] })}
          >
            <PlusIcon /> Add check
          </Button>
        </div>
      </div>
    </div>
  );
}

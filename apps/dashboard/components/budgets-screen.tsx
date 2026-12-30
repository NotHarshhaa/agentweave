"use client";

import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { BudgetMeter, budgetScope } from "@/components/budget-meter";
import { ChoiceSelect } from "@/components/choice-select";
import { ConfirmButton } from "@/components/confirm-button";
import { Field } from "@/components/field";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { send } from "@/lib/client";
import type { Budget, Membership } from "@/lib/types";
import { useAction } from "@/lib/use-action";

const WHOLE = "";

interface BudgetsScreenProps {
  organization: Membership;
  budgets: Budget[];
  /** Only admins of the installation limit whole organizations. */
  isAdmin: boolean;
}

export function BudgetsScreen({ organization, budgets, isAdmin }: BudgetsScreenProps) {
  const { busy, act } = useAction();
  const first = organization.projects[0]?.id ?? WHOLE;
  const [projectId, setProjectId] = useState(first);
  const [agentId, setAgentId] = useState("");
  const [period, setPeriod] = useState("month");
  const [limit, setLimit] = useState("");
  const path = `/organizations/${organization.id}/budgets`;

  return (
    <>
      {(isAdmin || organization.projects.length > 0) && (
        <form
          className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            const body = {
              projectId: projectId || null,
              agentId: (projectId && agentId.trim()) || null,
              period,
              limit: Number(limit),
            };
            void act(() => send("POST", path, body)).then((ok) => ok && setLimit(""));
          }}
        >
          <Field label="For" htmlFor="budget-project">
            <ChoiceSelect
              id="budget-project"
              label="For"
              className="w-full"
              value={projectId}
              disabled={busy}
              onChange={setProjectId}
              options={[
                ...organization.projects.map(({ id, name }) => ({
                  value: id,
                  label: `Project ${name}`,
                })),
                ...(isAdmin ? [{ value: WHOLE, label: "The whole organization" }] : []),
              ]}
            />
          </Field>
          <Field
            label="Agent (optional)"
            htmlFor="budget-agent"
            hint="The id of an agent, to limit only that one"
          >
            <Input
              id="budget-agent"
              className="font-mono"
              placeholder="support-agent"
              value={agentId}
              disabled={busy || projectId === WHOLE}
              onChange={({ target }) => setAgentId(target.value)}
            />
          </Field>
          <Field label="Limit in US dollars" htmlFor="budget-limit">
            <Input
              id="budget-limit"
              required
              type="number"
              min="0.000001"
              step="any"
              placeholder="50"
              value={limit}
              disabled={busy}
              onChange={({ target }) => setLimit(target.value)}
            />
          </Field>
          <Field label="Per" htmlFor="budget-period">
            <ChoiceSelect
              id="budget-period"
              label="Per"
              className="w-full"
              value={period}
              disabled={busy}
              onChange={setPeriod}
              options={[
                { value: "day", label: "Day" },
                { value: "month", label: "Month" },
              ]}
            />
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" disabled={busy}>
              <PlusIcon /> Add budget
            </Button>
          </div>
        </form>
      )}
      {budgets.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
          No budgets yet, so nothing limits what agents spend.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {budgets.map((budget) => (
            <li key={budget.id} className="flex flex-wrap items-center gap-4 p-4">
              <BudgetMeter budget={budget} />
              {(isAdmin || budget.projectId !== null) && (
                <span className="flex gap-2">
                  <LimitForm
                    budget={budget}
                    disabled={busy}
                    onSave={(next) =>
                      act(() => send("PUT", `${path}/${budget.id}`, { limit: next }))
                    }
                  />
                  <ConfirmButton
                    label="Remove"
                    title="Remove this budget?"
                    text={`${budgetScope(budget)}: nothing limits this any more, unless another budget does.`}
                    disabled={busy}
                    onConfirm={() => act(() => send("DELETE", `${path}/${budget.id}`))}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function LimitForm({
  budget,
  disabled,
  onSave,
}: {
  budget: Budget;
  disabled: boolean;
  onSave: (limit: number) => Promise<boolean>;
}) {
  const [value, setValue] = useState<string | null>(null);
  if (value === null) {
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => setValue(String(budget.limit))}
      >
        Change limit
      </Button>
    );
  }
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave(Number(value)).then((ok) => ok && setValue(null));
      }}
    >
      <Input
        aria-label="New limit in US dollars"
        className="h-8 w-28"
        type="number"
        min="0.000001"
        step="any"
        required
        autoFocus
        value={value}
        onChange={({ target }) => setValue(target.value)}
      />
      <Button type="submit" size="sm" disabled={disabled}>
        Save
      </Button>
    </form>
  );
}

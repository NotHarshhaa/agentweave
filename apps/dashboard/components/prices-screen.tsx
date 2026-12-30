"use client";

import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { Field } from "@/components/field";
import { ModelFields } from "@/components/model-fields";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { send } from "@/lib/client";
import type { Prices } from "@/lib/types";
import { useAction } from "@/lib/use-action";

export function PricesScreen({ prices, missing, providers }: Prices & { providers: string[] }) {
  const { busy, act } = useAction();
  const [model, setModel] = useState({
    provider: missing[0]?.provider ?? providers[0] ?? "",
    modelId: missing[0]?.modelId ?? "",
  });
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  // A provider that was used in the past may no longer be set up.
  const known = [...new Set([...providers, ...missing.map(({ provider }) => provider)])];
  const price = (id: string, label: string, value: string, onChange: (value: string) => void) => (
    <Field label={label} htmlFor={id} hint="US dollars per million tokens">
      <Input
        id={id}
        required
        type="number"
        min="0"
        step="any"
        value={value}
        disabled={busy}
        onChange={({ target }) => onChange(target.value)}
      />
    </Field>
  );

  return (
    <>
      {missing.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-medium text-sm">Used, but without a price</h2>
          <ul className="divide-y rounded-lg border">
            {missing.map(({ provider, modelId, calls }) => (
              <li
                key={`${provider}/${modelId}`}
                className="flex flex-wrap items-center gap-3 p-4 text-sm"
              >
                <span className="min-w-0 flex-1 break-all font-mono text-xs">
                  {provider}/{modelId}
                </span>
                <span className="text-muted-foreground">
                  {calls === 1 ? "1 call" : `${calls} calls`}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setModel({ provider, modelId });
                    document.getElementById("price-input")?.focus();
                  }}
                >
                  Set price
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <form
        className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          const body = {
            ...model,
            inputPerMillion: Number(input),
            outputPerMillion: Number(output),
          };
          void act(() => send("PUT", "/prices", body)).then((ok) => {
            if (!ok) return;
            setModel({ ...model, modelId: "" });
            setInput("");
            setOutput("");
          });
        }}
      >
        <ModelFields id="price" label="Model" providers={known} value={model} onChange={setModel} />
        {price("price-input", "Input", input, setInput)}
        {price("price-output", "Output", output, setOutput)}
        <div className="sm:col-span-2">
          <Button type="submit" size="sm" disabled={busy || !model.modelId.trim()}>
            Save price
          </Button>
        </div>
      </form>
      {prices.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {prices.map(({ provider, modelId, inputPerMillion, outputPerMillion, updatedBy }) => (
            <li
              key={`${provider}/${modelId}`}
              className="flex flex-wrap items-center gap-3 p-4 text-sm"
            >
              <span className="flex min-w-48 flex-1 flex-col">
                <span className="break-all font-mono text-xs">
                  {provider}/{modelId}
                </span>
                <span className="text-muted-foreground text-xs">Set by {updatedBy}</span>
              </span>
              <span className="tabular-nums">
                ${inputPerMillion} in, ${outputPerMillion} out
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setModel({ provider, modelId });
                  setInput(String(inputPerMillion));
                  setOutput(String(outputPerMillion));
                }}
              >
                Change
              </Button>
              <ConfirmButton
                label="Remove"
                title={`Remove the price of ${modelId}?`}
                text="Later calls have no cost and do not count towards budgets. What was recorded so far stays."
                disabled={busy}
                onConfirm={() =>
                  act(() => send("DELETE", `/prices?${new URLSearchParams({ provider, modelId })}`))
                }
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

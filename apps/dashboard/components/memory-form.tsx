"use client";

import { PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/field";
import { ModelFields } from "@/components/model-fields";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { toSlug } from "@/lib/agent-form";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

/** Well-known embedding models. Others can be entered. */
const defaultModels: Record<string, string> = {
  google: "gemini-embedding-001",
  openai: "text-embedding-3-small",
  gateway: "openai/text-embedding-3-small",
};

export function MemoryForm({ providers }: { providers: string[] }) {
  const router = useRouter();
  const { busy, act } = useAction();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [embedding, setEmbedding] = useState({
    provider: providers[0] ?? "",
    modelId: defaultModels[providers[0] ?? ""] ?? "",
  });
  const id = toSlug(name).slice(0, 40).replace(/-+$/, "");

  return (
    <form
      className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        void act(async () => {
          await send("POST", "/memories", { id, name, description, embedding });
          router.push(`/memories/${id}`);
        });
      }}
    >
      <Field label="Name" htmlFor="memory-name" hint={id && `Tools: memory__${id}__search, …`}>
        <Input
          id="memory-name"
          required
          value={name}
          placeholder="Support answers"
          onChange={({ target }) => setName(target.value)}
        />
      </Field>
      <Field
        label="What is in it"
        htmlFor="memory-description"
        hint="Tells agents when to search it"
      >
        <Input
          id="memory-description"
          required
          value={description}
          placeholder="Answers to common questions about orders and refunds"
          onChange={({ target }) => setDescription(target.value)}
        />
      </Field>
      <ModelFields
        id="memory-embedding"
        label="Embedding model"
        hint="Finds texts by meaning. Cannot change later."
        providers={providers}
        value={embedding}
        onChange={(value) =>
          setEmbedding(
            value.provider === embedding.provider
              ? value
              : { ...value, modelId: defaultModels[value.provider] ?? "" },
          )
        }
      />
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" disabled={busy || !id}>
          <PlusIcon /> Add memory
        </Button>
      </div>
    </form>
  );
}

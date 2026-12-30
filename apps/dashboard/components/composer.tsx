"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputProvider,
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInputController,
} from "@agentweave/ui/components/ai-elements/prompt-input";
import { Suggestion, Suggestions } from "@agentweave/ui/components/ai-elements/suggestion";
import { startRun } from "@/lib/run-actions";

interface ComposerProps {
  agents: { id: string; name: string }[];
  suggestions?: string[];
  /** Starts something else than a run, and returns the address of its page. */
  start?: (agentId: string, text: string) => Promise<string>;
}

const openRun = async (agentId: string, text: string) => `/runs/${await startRun(agentId, text)}`;

/** Starts one of the agents, then opens the page on which it answers. */
export function Composer(props: ComposerProps) {
  return (
    <PromptInputProvider>
      <ComposerForm {...props} />
    </PromptInputProvider>
  );
}

function ComposerForm({ agents, suggestions = [], start = openRun }: ComposerProps) {
  const router = useRouter();
  const { textInput } = usePromptInputController();
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const [starting, setStarting] = useState(false);

  const submit = async (text: string) => {
    if (starting) return;
    setStarting(true);
    try {
      router.push(await start(agentId, text));
    } catch (error) {
      setStarting(false);
      toast.error(error instanceof Error ? error.message : "The run could not be started.");
      // Tells the input to keep the text.
      throw error;
    }
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <PromptInput onSubmit={({ text }) => submit(text)}>
        <PromptInputBody>
          <PromptInputTextarea
            aria-label="Prompt"
            autoFocus
            placeholder="What should the agent do?"
          />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            {agents.length > 1 ? (
              <PromptInputSelect value={agentId} onValueChange={setAgentId}>
                <PromptInputSelectTrigger aria-label="Agent">
                  <PromptInputSelectValue />
                </PromptInputSelectTrigger>
                <PromptInputSelectContent>
                  {agents.map(({ id, name }) => (
                    <PromptInputSelectItem key={id} value={id}>
                      {name}
                    </PromptInputSelectItem>
                  ))}
                </PromptInputSelectContent>
              </PromptInputSelect>
            ) : (
              <span className="px-2 text-muted-foreground text-sm">{agents[0]?.name}</span>
            )}
          </PromptInputTools>
          <PromptInputSubmit
            aria-label="Start run"
            disabled={starting || !textInput.value.trim()}
            {...(starting && { status: "submitted" as const })}
          />
        </PromptInputFooter>
      </PromptInput>
      {suggestions.length > 0 && (
        <Suggestions>
          {suggestions.map((suggestion) => (
            <Suggestion key={suggestion} suggestion={suggestion} onClick={textInput.setInput} />
          ))}
        </Suggestions>
      )}
    </div>
  );
}

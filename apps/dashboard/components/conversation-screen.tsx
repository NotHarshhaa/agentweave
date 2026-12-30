"use client";

import { SendIcon, SquareIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-button";
import { LiveRun } from "@/components/live-run";
import { PageHeader } from "@/components/page";
import { PromptForm } from "@/components/prompt-form";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@agentweave/ui/components/ai-elements/message";
import { Button } from "@agentweave/ui/components/button";
import { Notice } from "@agentweave/ui/run/run-transcript";
import { send } from "@/lib/client";
import { cancelRun } from "@/lib/run-actions";
import { isActive } from "@/lib/types";
import type { Conversation, ConversationTurn } from "@/lib/types";
import { useAction } from "@/lib/use-action";
import { useRun } from "@/lib/use-run";

interface ConversationScreenProps {
  conversation: Conversation;
  /** Null if the agent is gone, so that nobody can answer. */
  agentName: string | null;
}

export function ConversationScreen({ conversation, agentName }: ConversationScreenProps) {
  const router = useRouter();
  const { busy, act } = useAction();
  const { id, title, turns } = conversation;
  const path = `/conversations/${id}`;
  const last = turns.at(-1);
  const form = (answering: boolean) =>
    agentName === null ? (
      <p className="border-t p-4 text-center text-muted-foreground text-sm">
        This agent no longer answers, because it was deleted.
      </p>
    ) : (
      <PromptForm
        label="Message"
        placeholder={`Write to ${agentName}`}
        button={
          <>
            <SendIcon /> Send
          </>
        }
        disabled={busy || answering}
        // The form is a new one after each message.
        autoFocus
        onSubmit={(prompt) => act(() => send("POST", `${path}/messages`, { prompt }))}
      />
    );

  return (
    <>
      <PageHeader title={title || "New conversation"}>
        {agentName && (
          <span className="hidden text-muted-foreground text-sm sm:inline">{agentName}</span>
        )}
        <ConfirmButton
          label={
            <>
              <Trash2Icon /> <span className="sr-only sm:not-sr-only">Delete</span>
            </>
          }
          title="Delete this conversation?"
          text="Its messages are gone from here. The runs that answered them stay."
          disabled={busy}
          onConfirm={() =>
            act(async () => {
              await send("DELETE", path);
              router.push("/conversations");
            })
          }
        />
      </PageHeader>
      <main className="flex min-h-0 flex-1 flex-col">
        {last ? (
          <LastTurn
            key={last.executionId}
            turn={last}
            earlier={turns.slice(0, -1)}
            renderForm={form}
          />
        ) : (
          <>
            <p className="m-auto p-6 text-muted-foreground text-sm">Nothing was said yet.</p>
            {form(false)}
          </>
        )}
      </main>
    </>
  );
}

/** Follows the answer to the latest message, below what was said before. */
function LastTurn({
  turn: { executionId, prompt },
  earlier,
  renderForm,
}: {
  turn: ConversationTurn;
  earlier: ConversationTurn[];
  renderForm: (answering: boolean) => React.ReactNode;
}) {
  const { run, connection } = useRun(executionId);
  const { busy, act } = useAction();
  const answering = isActive(run.status);
  return (
    <>
      <LiveRun
        prompt={prompt}
        run={run}
        before={earlier.map((turn) => (
          <EarlierTurn key={turn.executionId} {...turn} />
        ))}
      >
        {connection !== "open" && (
          <Notice title="Reconnecting…" text="The answer continues in the worker." />
        )}
        <RunLink executionId={executionId} />
      </LiveRun>
      <div className="mx-auto w-full max-w-3xl">
        {answering && (
          <div className="flex justify-center pb-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void act(() => cancelRun(executionId))}
            >
              <SquareIcon /> Stop
            </Button>
          </div>
        )}
        {renderForm(answering)}
      </div>
    </>
  );
}

function EarlierTurn({ executionId, prompt, output, status, error }: ConversationTurn) {
  return (
    <>
      <Message from="user">
        <MessageContent className="whitespace-pre-wrap break-words">{prompt}</MessageContent>
      </Message>
      {status === "completed" ? (
        <Message from="assistant" className="max-w-full">
          <MessageContent className="w-full">
            <MessageResponse>{output ?? ""}</MessageResponse>
          </MessageContent>
        </Message>
      ) : (
        <Notice
          title="No answer"
          text={error?.message ?? "This message was stopped, and the agent does not remember it."}
        />
      )}
      <RunLink executionId={executionId} />
    </>
  );
}

function RunLink({ executionId }: { executionId: string }) {
  return (
    <Link
      href={`/runs/${executionId}`}
      className="-mt-4 w-fit text-muted-foreground text-xs underline underline-offset-4"
    >
      Open this run
    </Link>
  );
}

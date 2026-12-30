"use client";

import type { ExecutionEvent, ExecutionEventType } from "@agentweave/agent-core";
import { useEffect, useReducer, useState } from "react";
import { applyEvent, emptyRun } from "@agentweave/ui/run/run-view";
import { isActive } from "./types";

const eventTypes = Object.keys({
  "execution.started": true,
  "agent.step.started": true,
  "agent.output.delta": true,
  "agent.step.completed": true,
  "tool.approval.requested": true,
  "tool.approval.resolved": true,
  "tool.call.started": true,
  "tool.call.completed": true,
  "tool.call.failed": true,
  "agent.completed": true,
  "agent.failed": true,
  "execution.cancelled": true,
} satisfies Record<ExecutionEventType, true>);

const RETRY_MS = 2000;

export type Connection = "open" | "reconnecting";

/** Replays a run's events, then follows it live until it ends. */
export function useRun(id: string) {
  const [run, dispatch] = useReducer(applyEvent, emptyRun);
  const [connection, setConnection] = useState<Connection>("open");

  useEffect(() => {
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let lastSequence = 0;

    const onEvent = (message: MessageEvent<string>) => {
      const event = JSON.parse(message.data) as ExecutionEvent;
      lastSequence = event.sequence;
      dispatch(event);
      const ended =
        event.type === "agent.completed" ||
        event.type === "agent.failed" ||
        event.type === "execution.cancelled";
      if (ended) source.close();
    };
    const connect = () => {
      source = new EventSource(
        `/api/v1/executions/${encodeURIComponent(id)}/events?after=${lastSequence}`,
      );
      source.onopen = () => setConnection("open");
      source.onerror = () => {
        setConnection("reconnecting");
        // The browser retries lost connections, but gives up on an error response, such as the one
        // it gets while the API restarts.
        if (source.readyState === EventSource.CLOSED) retry = setTimeout(connect, RETRY_MS);
      };
      for (const type of eventTypes) source.addEventListener(type, onEvent);
    };
    connect();
    return () => {
      clearTimeout(retry);
      source.close();
    };
  }, [id]);

  return { run, connection: isActive(run.status) ? connection : ("open" as const) };
}

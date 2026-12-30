"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@agentweave/ui/components/button";
import { Textarea } from "@agentweave/ui/components/textarea";

interface PromptFormProps {
  label: string;
  placeholder: string;
  button: ReactNode;
  disabled: boolean;
  autoFocus?: boolean;
  /** Returns whether to clear the text. */
  onSubmit: (text: string) => Promise<boolean>;
}

/** A field for messages, below what they lead to. Enter sends, and Shift+Enter starts a line. */
export function PromptForm({
  label,
  placeholder,
  button,
  disabled,
  autoFocus,
  onSubmit,
}: PromptFormProps) {
  const [text, setText] = useState("");
  const submit = () => {
    if (disabled || !text.trim()) return;
    void onSubmit(text.trim()).then((clear) => clear && setText(""));
  };
  return (
    <form
      className="flex w-full items-end gap-2 border-t p-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Textarea
        aria-label={label}
        autoFocus={autoFocus}
        placeholder={placeholder}
        className="max-h-40 min-h-10 resize-none"
        rows={1}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          submit();
        }}
      />
      <Button type="submit" disabled={disabled || !text.trim()}>
        {button}
      </Button>
    </form>
  );
}

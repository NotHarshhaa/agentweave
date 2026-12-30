"use client";

import { DotCanvas } from "@/components/dot-canvas";
import { word } from "@/lib/dot-shapes";

const name = word("AgentWeave");

/** The name in dots, which make way for the pointer. */
export function DotWord() {
  return (
    <div className="h-28 sm:h-44 lg:h-64">
      <DotCanvas shape={name} gap={7} />
    </div>
  );
}

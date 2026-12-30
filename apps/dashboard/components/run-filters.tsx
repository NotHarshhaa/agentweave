"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { statusLabel } from "@agentweave/ui/run/status-badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@agentweave/ui/components/select";
import { runStatuses } from "@/lib/types";

const ALL = "all";

export function RunFilters({ agents }: { agents: { id: string; name: string }[] }) {
  const router = useRouter();
  const params = useSearchParams();

  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value === ALL) next.delete(name);
    else next.set(name, value);
    router.replace(next.size > 0 ? `/runs?${next}` : "/runs");
  };
  const filter = (name: string, label: string, options: { value: string; label: string }[]) => (
    <Select value={params.get(name) ?? ALL} onValueChange={(value) => set(name, value)}>
      <SelectTrigger aria-label={label} size="sm" className="w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="flex flex-wrap gap-2">
      {filter("status", "Status", [
        { value: ALL, label: "All statuses" },
        ...runStatuses.map((status) => ({ value: status, label: statusLabel(status) })),
      ])}
      {filter("agent", "Agent", [
        { value: ALL, label: "All agents" },
        ...agents.map(({ id, name }) => ({ value: id, label: name })),
      ])}
    </div>
  );
}

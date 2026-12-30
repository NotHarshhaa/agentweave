"use client";

import type { UserRole } from "@agentweave/agent-core";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@agentweave/ui/components/select";

interface RoleSelectProps {
  label: string;
  value: UserRole;
  disabled?: boolean;
  onChange: (role: UserRole) => void;
}

export function RoleSelect({ label, value, disabled = false, onChange }: RoleSelectProps) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(role) => onChange(role === "admin" ? "admin" : "member")}
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="member">Member</SelectItem>
        <SelectItem value="admin">Admin</SelectItem>
      </SelectContent>
    </Select>
  );
}

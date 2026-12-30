"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@agentweave/ui/components/select";

interface ChoiceSelectProps {
  id?: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  disabled?: boolean;
  className?: string;
  onChange: (value: string) => void;
}

/** The component below does not accept an empty value. */
const EMPTY = "(empty)";

export function ChoiceSelect({
  id,
  label,
  value,
  options,
  disabled = false,
  className,
  onChange,
}: ChoiceSelectProps) {
  return (
    <Select
      value={value || EMPTY}
      disabled={disabled}
      onValueChange={(next) => onChange(next === EMPTY ? "" : next)}
    >
      <SelectTrigger id={id} size={id ? "default" : "sm"} aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value || EMPTY}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

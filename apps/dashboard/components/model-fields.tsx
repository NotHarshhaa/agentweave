import { Field } from "@/components/field";
import { Input } from "@agentweave/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@agentweave/ui/components/select";

interface Model {
  provider: string;
  modelId: string;
}

interface ModelFieldsProps {
  id: string;
  label: string;
  hint?: string;
  providers: string[];
  value: Model;
  onChange: (value: Model) => void;
}

/** Chooses a provider and one of its models. */
export function ModelFields({ id, label, hint, providers, value, onChange }: ModelFieldsProps) {
  return (
    <>
      <Field label="Provider" htmlFor={`${id}-provider`}>
        <Select
          value={value.provider}
          onValueChange={(provider) => onChange({ ...value, provider })}
        >
          <SelectTrigger id={`${id}-provider`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {providers.map((provider) => (
              <SelectItem key={provider} value={provider}>
                {provider}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label={label} htmlFor={`${id}-model`} hint={hint}>
        <Input
          id={`${id}-model`}
          value={value.modelId}
          className="font-mono"
          onChange={({ target }) => onChange({ ...value, modelId: target.value })}
        />
      </Field>
    </>
  );
}

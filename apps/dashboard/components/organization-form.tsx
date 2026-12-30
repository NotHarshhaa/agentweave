"use client";

import { useRouter } from "next/navigation";
import { NameForm } from "@/components/name-form";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

export function OrganizationForm() {
  const router = useRouter();
  const { busy, act } = useAction();
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium text-sm">Another organization</h2>
      <NameForm
        what="organization"
        placeholder="Acme"
        disabled={busy}
        onAdd={(input) =>
          act(async () => {
            await send("POST", "/organizations", input);
            router.push(`/organization?organization=${input.id}`);
          })
        }
      />
    </section>
  );
}

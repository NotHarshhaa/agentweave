import Link from "next/link";
import { cn } from "@agentweave/ui/lib/utils";

/** Choices that are part of the address, so that they can be shared. */
export function LinkTabs({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: string; active: boolean }[];
}) {
  return (
    <nav aria-label={label} className="flex w-fit gap-1 rounded-lg bg-muted p-1 text-sm">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground",
            item.active && "bg-background text-foreground shadow-xs",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

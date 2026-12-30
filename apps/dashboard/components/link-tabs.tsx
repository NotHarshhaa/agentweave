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
    <nav aria-label={label} className="flex w-fit divide-x border text-sm">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "px-4 py-2 text-muted-foreground hover:bg-accent hover:text-foreground",
            item.active &&
              "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

import { LinkTabs } from "@/components/link-tabs";
import type { Me } from "@/lib/types";

/** The organization that a page is about: the one in its address, else that of the project. */
export function pickOrganization(me: Me, asked: unknown, current: string | undefined) {
  const managed = me.organizations.filter(({ role }) => role === "admin");
  return (
    managed.find(({ id }) => id === asked) ??
    managed.find(({ id }) => id === current) ??
    managed[0] ??
    null
  );
}

/** Switches between the organizations that the user manages, if there are several. */
export function OrganizationTabs({ me, path, active }: { me: Me; path: string; active: string }) {
  const managed = me.organizations.filter(({ role }) => role === "admin");
  if (managed.length < 2) return null;
  return (
    <LinkTabs
      label="Organization"
      items={managed.map(({ id, name }) => ({
        href: `${path}?organization=${id}`,
        label: name,
        active: id === active,
      }))}
    />
  );
}

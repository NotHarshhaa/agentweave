import type { Metadata } from "next";
import { ApiKeysScreen } from "@/components/api-keys-screen";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { getApiKeys, getCurrentProject, getMe } from "@/lib/api";

export const metadata: Metadata = { title: "API keys" };

export default async function ApiKeysPage() {
  const [keys, me, project] = await Promise.all([getApiKeys(), getMe(), getCurrentProject()]);
  if (!keys.ok || !me.ok) return <FailedPage title="API keys" results={[keys, me]} />;
  return (
    <>
      <PageHeader title="API keys" />
      <PageBody>
        <p className="max-w-prose text-muted-foreground text-sm">
          Your own applications use the HTTP API with a key. A key can do what a member can, in one
          project{me.data.role === "admin" && ", unless you make it an admin"}.
        </p>
        <ApiKeysScreen
          keys={keys.data.keys.filter(({ revokedAt }) => revokedAt === null)}
          projects={me.data.organizations
            .filter(({ role }) => role === "admin")
            .flatMap(({ projects }) => projects)}
          current={project?.id ?? null}
          canCreateAdmins={me.data.role === "admin"}
        />
      </PageBody>
    </>
  );
}

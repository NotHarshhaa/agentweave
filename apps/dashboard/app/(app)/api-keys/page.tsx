import type { Metadata } from "next";
import { ApiKeysScreen } from "@/components/api-keys-screen";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { getApiKeys } from "@/lib/api";

export const metadata: Metadata = { title: "API keys" };

export default async function ApiKeysPage() {
  const keys = await getApiKeys();
  if (!keys.ok) return <FailedPage title="API keys" results={[keys]} />;
  return (
    <>
      <PageHeader title="API keys" />
      <PageBody>
        <p className="max-w-prose text-muted-foreground text-sm">
          Your own applications use the HTTP API with a key. A key can do what a member can, unless
          you make it an admin.
        </p>
        <ApiKeysScreen keys={keys.data.keys.filter(({ revokedAt }) => revokedAt === null)} />
      </PageBody>
    </>
  );
}

import type { Metadata } from "next";
import { AccountScreen } from "@/components/account-screen";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { getMe } from "@/lib/api";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const me = await getMe();
  if (!me.ok) return <FailedPage title="Account" results={[me]} />;
  const { name, role } = me.data;
  return (
    <>
      <PageHeader title="Account" />
      <PageBody>
        <p className="text-sm">
          Signed in as <strong className="font-medium">{name}</strong>,{" "}
          {role === "admin" ? "an admin" : "a member"}.
        </p>
        <AccountScreen />
      </PageBody>
    </>
  );
}

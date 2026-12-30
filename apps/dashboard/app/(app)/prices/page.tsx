import type { Metadata } from "next";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { PricesScreen } from "@/components/prices-screen";
import { getPrices, getProviders } from "@/lib/api";

export const metadata: Metadata = { title: "Model prices" };

export default async function PricesPage() {
  const [prices, providers] = await Promise.all([getPrices(), getProviders()]);
  if (!prices.ok || !providers.ok) {
    return <FailedPage title="Model prices" results={[prices, providers]} />;
  }
  return (
    <>
      <PageHeader title="Model prices" />
      <PageBody>
        <p className="max-w-prose text-muted-foreground text-sm">
          Costs and budgets need to know what your models cost. Copy the prices from your provider,
          because they change and depend on your contract. A new price counts from now on, and for
          earlier calls that had none. Cached tokens count like all others, so real costs can be
          lower. Embeddings are not included.
        </p>
        <PricesScreen {...prices.data} providers={providers.data.providers} />
      </PageBody>
    </>
  );
}

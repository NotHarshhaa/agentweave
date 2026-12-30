import type { Metadata } from "next";
import { DatasetEditor } from "@/components/dataset-editor";
import { FailedPage } from "@/components/failed-page";
import { getDataset, getProviders, getTools } from "@/lib/api";

export const metadata: Metadata = { title: "Edit dataset" };

export default async function EditDatasetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [dataset, providers, tools] = await Promise.all([
    getDataset(id),
    getProviders(),
    getTools(),
  ]);
  if (!dataset.ok || !providers.ok || !tools.ok) {
    return <FailedPage title="Edit dataset" results={[dataset, providers, tools]} />;
  }
  return (
    <DatasetEditor
      dataset={dataset.data.definition}
      providers={providers.data.providers}
      tools={tools.data.tools.map(({ name }) => name)}
    />
  );
}

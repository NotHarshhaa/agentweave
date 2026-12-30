import type { Metadata } from "next";
import { DatasetEditor } from "@/components/dataset-editor";
import { FailedPage } from "@/components/failed-page";
import { getProviders, getTools } from "@/lib/api";

export const metadata: Metadata = { title: "New dataset" };

export default async function NewDatasetPage() {
  const [providers, tools] = await Promise.all([getProviders(), getTools()]);
  if (!providers.ok || !tools.ok) {
    return <FailedPage title="New dataset" results={[providers, tools]} />;
  }
  return (
    <DatasetEditor
      dataset={null}
      providers={providers.data.providers}
      tools={tools.data.tools.map(({ name }) => name)}
    />
  );
}

import Link from "next/link";
import { PageBody, PageHeader } from "@/components/page";
import { Button } from "@agentweave/ui/components/button";

export default function NotFound() {
  return (
    <>
      <PageHeader title="Not found" />
      <PageBody>
        <div className="flex flex-col items-center gap-4 py-24 text-center">
          <h2 className="font-semibold text-2xl tracking-tight">There is nothing here</h2>
          <p className="text-muted-foreground">
            It may have been removed, belong to another project, or the link is wrong.
          </p>
          <Button asChild>
            <Link href="/runs">See all runs</Link>
          </Button>
        </div>
      </PageBody>
    </>
  );
}

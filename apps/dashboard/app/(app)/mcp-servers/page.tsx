import type { Metadata } from "next";
import { McpServerActions } from "@/components/mcp-server-actions";
import { McpServerForm } from "@/components/mcp-server-form";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { TimeAgo } from "@/components/time-ago";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@agentweave/ui/components/card";
import { getMcpServers } from "@/lib/api";

export const metadata: Metadata = { title: "MCP servers" };

export default async function McpServersPage() {
  const result = await getMcpServers();
  return (
    <>
      <PageHeader title="MCP servers" />
      <PageBody>
        {result.ok ? (
          <>
            <p className="max-w-prose text-muted-foreground text-sm">
              Agents can use the tools of these servers. Each call needs approval, unless the agent
              says otherwise. Only add servers that you trust: they see what agents send them, and
              their answers go to the model.
            </p>
            <McpServerForm />
            {result.data.servers.map(({ id, name, url, tokenVariable, tools, syncedAt }) => (
              <Card key={id}>
                <CardHeader>
                  <CardTitle>{name}</CardTitle>
                  <CardDescription className="break-all">
                    {url}
                    {tokenVariable && ` · token from ${tokenVariable}`} · tools read{" "}
                    <TimeAgo date={syncedAt} />
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  {tools.length === 0 && <p className="text-sm">This server has no tools.</p>}
                  <ul className="flex max-h-72 flex-col gap-3 overflow-y-auto">
                    {tools.map((tool) => (
                      <li key={tool.name} className="flex flex-col text-sm">
                        <span className="break-all font-mono">{tool.name}</span>
                        <span className="line-clamp-2 text-muted-foreground">
                          {tool.description}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <McpServerActions id={id} name={name} />
                </CardContent>
              </Card>
            ))}
          </>
        ) : (
          <Problem problem={result.problem} />
        )}
      </PageBody>
    </>
  );
}

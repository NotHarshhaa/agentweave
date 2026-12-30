import { DEFAULT_PROJECT_ID } from "@agentweave/agent-core";
import { ApiKeyStore } from "../api-keys.js";
import { AuditLog } from "../audit.js";
import { connectDatabase } from "../client.js";
import { OrganizationStore } from "../organizations.js";

const usage = `Usage:
  pnpm api-key create <name>                  Creates a key for the default project, and prints it once
  pnpm api-key create --project <id> <name>   The same, for another project
  pnpm api-key create --admin <name>          The same, for a key that can manage and use everything
  pnpm api-key list
  pnpm api-key revoke <id>`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [command, ...rest] = process.argv.slice(2);
const admin = command === "create" && rest[0] === "--admin";
const chosen = command === "create" && rest[0] === "--project";
const projectId = admin ? null : (chosen && rest[1]) || DEFAULT_PROJECT_ID;
const argument = rest
  .slice(admin ? 1 : chosen ? 2 : 0)
  .join(" ")
  .trim();
if (command !== "list" && !((command === "create" || command === "revoke") && argument)) {
  fail(usage);
}
const url = process.env.DATABASE_URL || fail("Set DATABASE_URL.");

const database = connectDatabase(url);
const keys = new ApiKeyStore(database.db);
const organizations = new OrganizationStore(database.db);
const audit = async (action: string, target: string, project: string | null, name: string) => {
  const found = project === null ? null : await organizations.getProject(project);
  await new AuditLog(database.db).record([
    {
      actor: { type: "system", id: null, name: "Command line" },
      action,
      target,
      organizationId: found?.organizationId ?? null,
      projectId: project,
      details: { name },
    },
  ]);
};
try {
  if (projectId !== null && command === "create" && !(await organizations.getProject(projectId))) {
    console.error(`There is no project "${projectId}".`);
    process.exitCode = 1;
  } else if (command === "create") {
    const { id, key } = await keys.create(
      argument,
      admin ? "admin" : "member",
      projectId ?? undefined,
    );
    await audit("api_key.created", id, projectId, argument);
    console.log(`Created key ${id}. Copy it now, because it is not shown again:\n\n${key}\n`);
  } else if (command === "list") {
    const all = await keys.list();
    if (all.length === 0) console.log("There are no keys.");
    for (const { id, name, projectId: project, createdAt, revokedAt } of all) {
      const state = revokedAt ? `revoked ${revokedAt.toISOString()}` : "active";
      console.log(
        `${id}  created ${createdAt.toISOString()}  ${state}  ${project ?? "(admin)"}  ${name}`,
      );
    }
  } else if (await keys.revoke(argument)) {
    const revoked = await keys.get(argument);
    await audit("api_key.revoked", argument, revoked!.projectId, revoked!.name);
    console.log("Revoked.");
  } else {
    console.error("There is no active key with that id. See: pnpm api-key list");
    process.exitCode = 1;
  }
} finally {
  await database.close();
}

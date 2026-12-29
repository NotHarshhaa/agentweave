import { ApiKeyStore } from "../api-keys.js";
import { connectDatabase } from "../client.js";

const usage = `Usage:
  pnpm api-key create <name>   Creates a key and prints it once
  pnpm api-key list
  pnpm api-key revoke <id>`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [command, ...rest] = process.argv.slice(2);
const argument = rest.join(" ").trim();
if (command !== "list" && !((command === "create" || command === "revoke") && argument)) {
  fail(usage);
}
const url = process.env.DATABASE_URL || fail("Set DATABASE_URL.");

const database = connectDatabase(url);
const keys = new ApiKeyStore(database.db);
try {
  if (command === "create") {
    const { id, key } = await keys.create(argument);
    console.log(`Created key ${id}. Copy it now, because it is not shown again:\n\n${key}\n`);
  } else if (command === "list") {
    const all = await keys.list();
    if (all.length === 0) console.log("There are no keys.");
    for (const { id, name, createdAt, revokedAt } of all) {
      const state = revokedAt ? `revoked ${revokedAt.toISOString()}` : "active";
      console.log(`${id}  created ${createdAt.toISOString()}  ${state}  ${name}`);
    }
  } else if (await keys.revoke(argument)) {
    console.log("Revoked.");
  } else {
    console.error("There is no active key with that id. See: pnpm api-key list");
    process.exitCode = 1;
  }
} finally {
  await database.close();
}

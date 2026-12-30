import { userRoles } from "@agentweave/agent-core";
import type { UserRole } from "@agentweave/agent-core";
import { AuditLog } from "../audit.js";
import { connectDatabase } from "../client.js";
import { UserStore } from "../users.js";

const usage = `Usage:
  pnpm user invite <admin|member>   Prints a link with which somebody can join
  pnpm user reset <email>           Prints a link with which a user can set a new password
  pnpm user list`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [command, argument = ""] = process.argv.slice(2);
const valid =
  command === "list" ||
  (command === "invite" && userRoles.includes(argument as UserRole)) ||
  (command === "reset" && argument !== "");
if (!valid) fail(usage);
const url = process.env.DATABASE_URL || fail("Set DATABASE_URL.");
const dashboard = (process.env.AGENTWEAVE_DASHBOARD_URL || "http://localhost:3001").replace(
  /\/+$/,
  "",
);
/** After the #, so that it does not end up in the logs of servers. */
const link = (token: string) => `${dashboard}/join#${token}`;

const database = connectDatabase(url);
const users = new UserStore(database.db);
const audit = (action: string, target: string, organizationId: string | null, role: UserRole) =>
  new AuditLog(database.db).record([
    {
      actor: { type: "system", id: null, name: "Command line" },
      action,
      target,
      organizationId,
      projectId: null,
      details: { role },
    },
  ]);
try {
  if (command === "invite") {
    const { token, invite } = await users.createInvite(argument as UserRole, "Command line");
    await audit("invite.created", invite.id, invite.organizationId, invite.role);
    console.log(`Open this link to join. It works once, for 7 days:\n\n${link(token)}\n`);
  } else if (command === "reset") {
    const user = (await users.list()).find(({ email }) => email === argument.toLowerCase());
    const reset = user && (await users.createPasswordReset(user.id, "Command line"));
    if (reset) {
      await audit("user.reset_link_created", user.id, null, user.role);
      console.log(`Open this link to set a new password. It works once:\n\n${link(reset.token)}\n`);
    } else {
      console.error("There is no active user with that email address. See: pnpm user list");
      process.exitCode = 1;
    }
  } else {
    const all = await users.list();
    if (all.length === 0) console.log("There are no users. Add one: pnpm user invite admin");
    for (const { email, name, role, disabledAt } of all) {
      console.log(`${role.padEnd(6)}  ${disabledAt ? "disabled" : "active  "}  ${email}  ${name}`);
    }
  }
} finally {
  await database.close();
}

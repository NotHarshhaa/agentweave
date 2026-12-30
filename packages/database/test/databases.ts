import pg from "pg";
import { connectDatabase } from "../src/index.js";
import { openPglite } from "../src/testing/index.js";

/** Test files run at the same time and share the server, so only one may migrate it at once. */
async function openServer(connectionString: string) {
  const database = connectDatabase(connectionString);
  return {
    ...database,
    migrate: async () => {
      const lock = new pg.Client({ connectionString });
      await lock.connect();
      try {
        await lock.query("select pg_advisory_lock(hashtext('agentweave-test-migrations'))");
        await database.migrate();
      } finally {
        // Also releases the lock.
        await lock.end();
      }
    },
  };
}

const serverUrl = process.env.TEST_DATABASE_URL;
/** The databases that every store is tested on. */
export const targets = [
  { name: "PGlite", open: openPglite, skip: false },
  {
    name: "PostgreSQL server (TEST_DATABASE_URL)",
    open: () => openServer(serverUrl!),
    skip: !serverUrl,
  },
];

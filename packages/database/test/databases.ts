import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import pg from "pg";
import { connectDatabase, migrationsFolder } from "../src/index.js";
import type { Database } from "../src/index.js";

/** PGlite is PostgreSQL compiled to WebAssembly, so these tests need no database server. */
async function openPglite() {
  const client = new PGlite();
  const db = drizzle(client, { casing: "snake_case" });
  return {
    db: db as Database,
    migrate: () => migrate(db, { migrationsFolder }),
    close: () => client.close(),
  };
}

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

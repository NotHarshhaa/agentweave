import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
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

const serverUrl = process.env.TEST_DATABASE_URL;
/** The databases that every store is tested on. */
export const targets = [
  { name: "PGlite", open: openPglite, skip: false },
  {
    name: "PostgreSQL server (TEST_DATABASE_URL)",
    open: async () => connectDatabase(serverUrl!),
    skip: !serverUrl,
  },
];

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { migrationsFolder } from "../client.js";
import type { Database } from "../client.js";

/** Opens PostgreSQL compiled to WebAssembly, so that tests need no database server. */
export async function openPglite() {
  const client = new PGlite({ extensions: { vector } });
  const db = drizzle(client, { casing: "snake_case" });
  return {
    db: db as Database,
    migrate: () => migrate(db, { migrationsFolder }),
    close: () => client.close(),
  };
}

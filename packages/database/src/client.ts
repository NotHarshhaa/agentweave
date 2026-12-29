import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";

/** A Drizzle database on any PostgreSQL driver. */
export type Database = PgDatabase<PgQueryResultHKT>;

export const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

/** Opens a connection pool. Call `close` before the process exits. */
export function connectDatabase(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  // A dropped idle connection is replaced on next use. Without a listener it would end the process.
  pool.on("error", (error) => {
    console.warn(`Idle PostgreSQL connection failed: ${error.message}`);
  });
  const db = drizzle(pool, { casing: "snake_case" });

  return {
    db: db as Database,
    migrate: () => migrate(db, { migrationsFolder }),
    close: () => pool.end(),
  };
}

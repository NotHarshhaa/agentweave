import { connectDatabase } from "../client.js";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL to the database to migrate.");
  process.exit(1);
}

const database = connectDatabase(url);
try {
  await database.migrate();
  console.log("Database is up to date.");
} finally {
  await database.close();
}

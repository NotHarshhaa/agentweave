import { defineConfig } from "nitro";

// Read while building, so that the server includes the PostgreSQL backend.
process.env.WORKFLOW_TARGET_WORLD ??= "@workflow/world-postgres";

export default defineConfig({
  preset: "node-server",
  serverDir: "./server",
  modules: ["workflow/nitro"],
});

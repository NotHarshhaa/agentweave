import { fileURLToPath } from "node:url";
import { defineConfig } from "nitro";

// Read while building, so that the server includes the PostgreSQL backend.
process.env.WORKFLOW_TARGET_WORLD ??= "@workflow/world-postgres";

const testing = process.env.CRASH_TEST === "1";
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  preset: "node-server",
  serverDir: "./server",
  modules: ["workflow/nitro"],
  // Under node_modules, because the build never ends if it finds other build output in this folder.
  ...(testing && {
    // It needs tools of its own, which must never be in a real worker.
    alias: { "@agentweave/registries": file("./crash-test/registries.ts") },
    output: { dir: file("./node_modules/.output-crash-test") },
    buildDir: file("./node_modules/.nitro-crash-test"),
  }),
});

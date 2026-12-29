import { DurableSteps } from "@agentweave/agent-runtime";
import { connectDatabase, PostgresExecutionStore } from "@agentweave/database";
import { providers, tools } from "worker-registries";
import { definePlugin } from "nitro";
import { getWorld } from "workflow/runtime";
import { setDurableSteps } from "../../durable-steps";

/** Starts the queue worker, which also picks up the runs that a crash interrupted. */
export default definePlugin(() => {
  const store = new PostgresExecutionStore(connectDatabase(process.env.DATABASE_URL!).db);
  setDurableSteps(new DurableSteps({ store, providers, tools }));

  void (async () => {
    const world = await getWorld();
    await world.start?.();
  })().catch((error: unknown) => {
    // A server that looks healthy but runs nothing is worse than one that is down.
    console.error("The worker could not start.", error);
    process.exit(1);
  });
});

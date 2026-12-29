import { definePlugin } from "nitro";
import { getWorld } from "workflow/runtime";

/** Starts the queue worker, which also picks up the runs that a crash interrupted. */
export default definePlugin(() => {
  void (async () => {
    const world = await getWorld();
    await world.start?.();
  })();
});

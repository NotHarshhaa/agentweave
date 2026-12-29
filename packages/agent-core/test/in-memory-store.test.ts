import { describe, it } from "vitest";
import { InMemoryExecutionStore } from "../src/index.js";
import { executionStoreContract } from "../src/testing/index.js";

describe("InMemoryExecutionStore", () => {
  it.each(executionStoreContract)("$name", ({ run }) => run(new InMemoryExecutionStore()));
});

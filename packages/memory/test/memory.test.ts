import { MemoryStore } from "@agentweave/database";
import { openPglite } from "@agentweave/database/testing";
import { ToolRegistry, UnknownToolError } from "@agentweave/tool-registry";
import type { AgentTool } from "@agentweave/tool-registry";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { MemoryLibrary, MemoryTools } from "../src/index.js";

/** Counts some words, so that texts with the same words are close to each other. */
const words = ["refund", "days", "shipping", "price"];
const embed = vi.fn(async (_model: unknown, texts: string[]) =>
  texts.map((text) => [0.01, ...words.map((word) => text.toLowerCase().split(word).length - 1)]),
);

let database: Awaited<ReturnType<typeof openPglite>>;
let store: MemoryStore;
let library: MemoryLibrary;

beforeAll(async () => {
  database = await openPglite();
  await database.migrate();
  store = new MemoryStore(database.db, "default");
  library = new MemoryLibrary({ store, embed });
}, 60_000);
afterAll(() => database.close());
beforeEach(async () => {
  await database.db.execute("truncate memories cascade");
  await store.create(faq, "Me");
});

const embedding = { provider: "test", modelId: "words" };
const faq = { id: "faq", name: "FAQ", description: "Answers for customers", embedding };
const context = {
  executionId: "0b0f6b1e-6f0f-4c39-8b0e-2f6f0d3e5a11",
  toolCallId: "call",
  idempotencyKey: "key",
  abortSignal: undefined,
};
const tools = () => new MemoryTools({ library, others: new ToolRegistry().register(other) });
const other: AgentTool = {
  name: "other",
  description: "",
  inputSchema: null as never,
  execute: () => null,
};

it("finds texts by meaning, best first, and only in the same memory", async () => {
  await store.create({ ...faq, id: "secret" }, "Me");
  await library.save({ ...faq, id: "secret" }, { title: "x", text: "refund" }, { createdBy: "Me" });
  await library.save(faq, { title: "Shipping", text: "The shipping price." }, { createdBy: "Me" });
  await library.save(faq, { title: "Refunds", text: "A refund takes days." }, { createdBy: "Me" });
  const matches = await library.search(faq, "refund");
  expect(matches.map(({ title }) => title)).toEqual(["Refunds", "Shipping"]);
  expect(matches[0]!.score).toBeGreaterThan(0.7);
  expect(await library.search(faq, "refund", { limit: 1 })).toHaveLength(1);
});

it("searches the passages of long texts", async () => {
  const text = `${"Nothing here. ".repeat(200)}\n\nThe shipping takes days.`;
  await library.save(faq, { title: "Long", text }, { createdBy: "Me" });
  const [match] = await library.search(faq, "shipping");
  expect(match!.text).toContain("The shipping takes days.");
  expect(match!.text.length).toBeLessThan(1600);
  expect(await store.get("faq")).toMatchObject({ entryCount: 1 });
});

it("deletes entries with their passages, and memories with their entries", async () => {
  const id = await library.save(faq, { title: "a", text: "refund" }, { createdBy: "Me" });
  expect(await store.deleteEntry("other", id)).toBe(false);
  expect(await store.deleteEntry("faq", id)).toBe(true);
  expect(await library.search(faq, "refund")).toEqual([]);
  await library.save(faq, { title: "a", text: "refund" }, { createdBy: "Me" });
  expect(await store.delete("faq")).toBe(true);
  expect(await library.search(faq, "refund")).toEqual([]);
});

it("offers two tools for each memory, and asks before an agent saves", async () => {
  const all = await tools().list();
  expect(all.map(({ name, permission }) => [name, permission])).toEqual([
    ["other", undefined],
    ["memory__faq__search", undefined],
    ["memory__faq__save", "ask"],
  ]);
  const resolved = await tools().resolve(["memory__faq__save", "other"]);
  expect(resolved.map(({ name }) => name)).toEqual(["memory__faq__save", "other"]);
  await expect(tools().resolve(["memory__gone__search"])).rejects.toThrow(UnknownToolError);
});

it("saves an entry once, even if the call is repeated after a crash", async () => {
  const [save, search] = await tools().resolve(["memory__faq__save", "memory__faq__search"]);
  const entry = { title: "Refunds", text: "A refund takes 5 days." };
  await save!.execute(entry, context);
  await save!.execute(entry, context);
  expect(await store.listEntries("faq")).toMatchObject([
    { ...entry, executionId: context.executionId },
  ]);
  expect(await search!.execute({ query: "refund" }, context)).toMatchObject([entry]);
});

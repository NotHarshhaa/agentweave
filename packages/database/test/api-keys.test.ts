import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiKeyStore, schema } from "../src/index.js";
import { targets } from "./databases.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

describe.each(targets)("ApiKeyStore on $name", ({ open, skip }) => {
  describe.skipIf(skip)("", () => {
    let database: Awaited<ReturnType<typeof open>>;
    let keys: ApiKeyStore;

    beforeAll(async () => {
      database = await open();
      await database.migrate();
      keys = new ApiKeyStore(database.db);
    }, 60_000);
    afterAll(() => database.close());

    it("accepts a key it created, and no other", async () => {
      const { key, ...record } = await keys.create("Website");
      expect(key).toMatch(/^aw_[\w-]{43}$/);
      expect(await keys.verify(key)).toEqual(record);
      for (const other of ["", "aw_", `${key}x`, key.toLowerCase(), record.id]) {
        expect(await keys.verify(other)).toBeNull();
      }
    });

    it("stores no key in a readable form", async () => {
      const { id, key } = await keys.create("Secret");
      const rows = await database.db.select().from(schema.apiKeys).where(eq(schema.apiKeys.id, id));
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(key.slice(3));
    });

    it("refuses a revoked key and leaves the others alone", async () => {
      const first = await keys.create("First");
      const second = await keys.create("Second");
      expect(await keys.revoke(first.id)).toBe(true);
      expect(await keys.verify(first.key)).toBeNull();
      expect(await keys.verify(second.key)).not.toBeNull();
      expect((await keys.list()).find(({ id }) => id === first.id)?.revokedAt).toBeInstanceOf(Date);

      expect(await keys.revoke(first.id)).toBe(false);
      expect(await keys.revoke(randomUUID())).toBe(false);
      expect(await keys.revoke("not-a-uuid")).toBe(false);
    });
  });
});

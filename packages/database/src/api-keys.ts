import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Database } from "./client.js";
import { apiKeys } from "./schema.js";
import { isUuid } from "./uuid.js";

export interface ApiKeyRecord {
  id: string;
  /** Says who or what uses the key. */
  name: string;
  createdAt: Date;
  revokedAt: Date | null;
}

const columns = {
  id: apiKeys.id,
  name: apiKeys.name,
  createdAt: apiKeys.createdAt,
  revokedAt: apiKeys.revokedAt,
};

/** Keys for the HTTP API. Only their hashes are stored, so a lost key cannot be recovered. */
export class ApiKeyStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** The returned `key` is not available again. */
  async create(name: string): Promise<ApiKeyRecord & { key: string }> {
    const key = `aw_${randomBytes(32).toString("base64url")}`;
    const [record] = await this.#db
      .insert(apiKeys)
      .values({ id: randomUUID(), name, keyHash: hash(key) })
      .returning(columns);
    return { ...record!, key };
  }

  /** The key's record, or null if there is no such key or it was revoked. */
  async verify(key: string): Promise<ApiKeyRecord | null> {
    const [record] = await this.#db
      .select(columns)
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, hash(key)), isNull(apiKeys.revokedAt)));
    return record ?? null;
  }

  /** Oldest first, including revoked ones. */
  async list(): Promise<ApiKeyRecord[]> {
    return this.#db.select(columns).from(apiKeys).orderBy(asc(apiKeys.createdAt));
  }

  /** Returns false if there is no such key, or if it was already revoked. */
  async revoke(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const revoked = await this.#db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
      .returning({ id: apiKeys.id });
    return revoked.length > 0;
  }
}

/** A fast hash is enough, because keys are random and far too long to guess. */
function hash(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

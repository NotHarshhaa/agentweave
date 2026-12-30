import type { ModelPrice, ModelPriceRecord } from "@agentweave/agent-core";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import { modelCalls, modelPrices } from "./schema.js";

/** What models cost. The same for all projects. */
export class PriceStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  async list(): Promise<ModelPriceRecord[]> {
    return this.#db
      .select()
      .from(modelPrices)
      .orderBy(asc(modelPrices.provider), asc(modelPrices.modelId));
  }

  /** Models that were used but have no price, so that nobody knows what they cost. */
  async listMissing(): Promise<{ provider: string; modelId: string; calls: number }[]> {
    return this.#db
      .select({
        provider: modelCalls.provider,
        modelId: modelCalls.modelId,
        calls: sql<number>`count(*)`.mapWith(Number),
      })
      .from(modelCalls)
      .where(isNull(modelCalls.cost))
      .groupBy(modelCalls.provider, modelCalls.modelId)
      .orderBy(asc(modelCalls.provider), asc(modelCalls.modelId));
  }

  /** Applies to later calls, and to those so far that had no price yet. The others keep theirs. */
  async set(price: ModelPrice, updatedBy: string): Promise<ModelPriceRecord> {
    const { provider, modelId, inputPerMillion, outputPerMillion } = price;
    const values = { inputPerMillion, outputPerMillion, updatedBy, updatedAt: new Date() };
    return this.#db.transaction(async (tx) => {
      const [saved] = await tx
        .insert(modelPrices)
        .values({ provider, modelId, ...values })
        .onConflictDoUpdate({
          target: [modelPrices.provider, modelPrices.modelId],
          set: values,
        })
        .returning();
      await tx
        .update(modelCalls)
        .set({
          cost: sql`(${modelCalls.inputTokens} * ${inputPerMillion}::float8 + ${modelCalls.outputTokens} * ${outputPerMillion}::float8) / 1000000`,
        })
        .where(
          and(
            eq(modelCalls.provider, provider),
            eq(modelCalls.modelId, modelId),
            isNull(modelCalls.cost),
          ),
        );
      return saved!;
    });
  }

  /** What was recorded so far stays. */
  async delete(provider: string, modelId: string): Promise<boolean> {
    const deleted = await this.#db
      .delete(modelPrices)
      .where(and(eq(modelPrices.provider, provider), eq(modelPrices.modelId, modelId)))
      .returning({ modelId: modelPrices.modelId });
    return deleted.length > 0;
  }
}

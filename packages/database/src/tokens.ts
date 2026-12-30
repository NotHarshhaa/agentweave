import { createHash, randomBytes } from "node:crypto";

/** A secret that nobody can guess. The prefix tells people and secret scanners what it is. */
export const createToken = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

/** A fast hash is enough, because tokens are random and far too long to guess. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

import { SESSION_PREFIX } from "@agentweave/database";
import type { ApiKeyStore, OrganizationStore, UserStore } from "@agentweave/database";
import type { Caller } from "./http.js";

export interface AuthenticateOptions {
  users: Pick<UserStore, "verifySession">;
  keys: Pick<ApiKeyStore, "verify">;
  organizations: Pick<OrganizationStore, "membershipsOf">;
}

/** Returns a function that says whose session or API key a secret is, or null if it is not valid. */
export function authenticateWith({ users, keys, organizations }: AuthenticateOptions) {
  return async (secret: string): Promise<Caller | null> => {
    if (secret.startsWith(`${SESSION_PREFIX}_`)) {
      const user = await users.verifySession(secret);
      if (!user) return null;
      const { id, name, role } = user;
      const memberships = await organizations.membershipsOf(id);
      return { id, name, role, userId: id, projectId: null, organizations: memberships };
    }
    const key = await keys.verify(secret);
    if (!key) return null;
    const { id, name, role, projectId } = key;
    return { id, name, role, userId: null, projectId, organizations: {} };
  };
}

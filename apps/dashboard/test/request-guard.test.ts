import { describe, expect, it } from "vitest";
import { isTrustedRequest } from "../lib/request-guard";

const check = (method: string, host: string | null, origin: string | null, allowed?: string) =>
  isTrustedRequest({ method, host, origin }, allowed);

describe("isTrustedRequest", () => {
  it.each(["localhost:3001", "127.0.0.1:3001", "[::1]:3001", "LOCALHOST:3001"])(
    "accepts pages on %s",
    (host) => {
      expect(check("GET", host, null)).toBe(true);
      expect(check("POST", host, `http://${host}`)).toBe(true);
    },
  );

  it.each(["evil.example:3001", "localhost.evil.example", "", null])("rejects host %s", (host) => {
    expect(check("GET", host, null)).toBe(false);
  });

  it("rejects changes that another origin asks for", () => {
    for (const origin of ["https://evil.example", "http://localhost:3000", "null", null]) {
      expect(check("POST", "localhost:3001", origin)).toBe(false);
    }
  });

  it("accepts hosts that the operator adds", () => {
    const allowed = "agents.example.com, other.example.com";
    expect(check("POST", "agents.example.com", "https://agents.example.com", allowed)).toBe(true);
    expect(check("GET", "third.example.com", null, allowed)).toBe(false);
  });
});

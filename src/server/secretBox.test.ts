import { describe, expect, it } from "vitest";
import { MissingSecretKeyError, open, seal } from "./secretBox";

const K = "a-long-random-test-key-1234567890";

describe("secretBox", () => {
  it("locks a token so it isn't readable, and opens it again with the same key", () => {
    const s = seal("EAAG-secret-token", K);
    expect(s).not.toContain("EAAG");
    expect(open(s, K)).toBe("EAAG-secret-token");
  });
  it("gives nothing back with the wrong key or a changed value", () => {
    const s = seal("tok", K);
    expect(open(s, "another-long-random-key-0987654321")).toBeNull();
    expect(open(s.slice(0, -4) + "AAAA", K)).toBeNull();
    expect(open("garbage", K)).toBeNull();
  });
  it("refuses to lock anything without a key", () => {
    expect(() => seal("tok", "")).toThrow(MissingSecretKeyError);
    expect(() => seal("tok", "short")).toThrow(MissingSecretKeyError);
  });
});

import { describe, expect, it } from "vitest";

import { unwrap } from "./api-response";

describe("unwrap", () => {
  it("returns the result of the envelope", () => {
    expect(unwrap({ code: 200, result: 5 })).toBe(5);
  });

  it("throws when the result is missing", () => {
    expect(() => unwrap({ code: 200, message: "x" })).toThrow();
  });
});

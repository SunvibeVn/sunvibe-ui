import { expect, test } from "@playwright/test";

test("passes", () => expect(1).toBe(1));
test("is skipped", () => test.skip(true, "a skipped spec shows in the evidence"));
test("fails when asked", () => expect(process.env.FIXTURE_FAILS).toBeUndefined());

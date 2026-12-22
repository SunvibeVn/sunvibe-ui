import { expect, test as base } from "@playwright/test";

/** With FIXTURE_TEARDOWN_FAILS the worker fails after its last test: an error that belongs to no test. */
const test = base.extend<object, { teardown: void }>({
  teardown: [
    async ({}, use) => {
      await use();
      if (process.env.FIXTURE_TEARDOWN_FAILS) throw new Error("teardown of the worker");
    },
    { scope: "worker", auto: true },
  ],
});

test("passes", () => expect(1).toBe(1));
test("is skipped", () => test.skip(true, "a skipped spec shows in the evidence"));
test("fails when asked", () => expect(process.env.FIXTURE_FAILS).toBeUndefined());

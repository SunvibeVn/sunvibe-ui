import { test } from "@playwright/test";

import { forwardRequest } from "../../support/forward-request";

// Fails on purpose: the server of e2e/forward-request.spec.ts cuts the connection of the forwarded request.
test("a forwarded request gets no answer", async ({ page }) => {
  await page.route("**/cut", async (route) => {
    await route.fulfill({ response: await forwardRequest(route) });
  });
  await page.goto(process.env.FORWARD_SERVER_URL ?? "");
  await page.evaluate(
    ([token, other]) =>
      fetch("/cut", { headers: { Authorization: `Bearer ${token}`, "X-Made-Up": `${other}` } }).then(() => undefined),
    [process.env.FORWARD_TOKEN, process.env.FORWARD_OTHER],
  );
});

import { expect, it } from "vitest";

import { controlClass } from "./control-class";

it("controlClass_usesLineStrongAndControlRadius", () => {
  const tokens = controlClass().split(" ");
  expect(tokens).toEqual(expect.arrayContaining([
    "rounded-control", "border-line-strong", "bg-surface", "placeholder:text-ink-muted", "text-body", "sm:text-small",
  ]));
});

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import { busyOf } from "./busy-text";

const http = (status: number, code: string, retryAfterSeconds?: number) => ({ ok: false as const, kind: "http" as const, status, code, fieldErrors: [], retryAfterSeconds });
const t = createTranslator({ locale: "en", messages: en, namespace: "OwnerLeads" });
const words = (status: number, code: string, seconds?: number) => {
  const { busy } = busyOf(http(status, code, seconds));
  return busy === undefined ? null : t("errors.busy", busy);
};

describe("busyOf (SV-485): the server took nothing, and names the time to wait", () => {
  it.each([
    [503, "CHANGE_IN_PROGRESS"],
    [503, "MEDIA_SERVER_BUSY"],
    [429, "RATE_LIMITED"],
  ])("busy_%s_%s_namesTheWait", (status, code) => {
    expect(words(status, code, 2)).toContain("Wait 2 seconds,");
    expect(words(status, code, 1)).toContain("Wait 1 second,");
    expect(words(status, code, 90)).toContain("Wait 90 seconds,");
    expect(words(status, code, 91)).toContain("Wait 2 minutes,");
    expect(words(status, code)).toContain("Wait a moment,");
  });

  it("busy_otherAnswers_areNot", () => {
    expect(busyOf(http(503, "MEDIA_STORE_UNAVAILABLE", 5))).toEqual({});
    expect(busyOf(http(500, "INTERNAL_ERROR"))).toEqual({});
    expect(busyOf(http(409, "CHANGE_IN_PROGRESS"))).toEqual({});
    expect(busyOf({ ok: false, kind: "network" })).toEqual({});
  });

  it("busy_theTerritoriesSayTheSame", () => {
    expect(en.SaleTerritories.errors.busy).toBe(en.OwnerLeads.errors.busy);
  });
});

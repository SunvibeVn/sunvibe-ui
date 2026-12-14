import { describe, expect, it } from "vitest";

import en from "./messages/en.json";

/** Every string value under `node`, with its dotted key path from `prefix`. */
function stringLeaves(node: unknown, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  if (node === null || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, value]) => stringLeaves(value, prefix === "" ? key : `${prefix}.${key}`));
}

const TEXTS = stringLeaves(en.BrokerageAgreement);

/**
 * The texts of the brokerage agreement namespace (brokerage-agreement E05-S11, S11-D13, BR-19, UF-5, UF-7): the staff
 * record of the signed paper agreement is never called an online confirmation, a signature or an e-signature of the
 * owner; "online" names only the owner's own online answer on an old row.
 */
describe("BrokerageAgreement texts, the paper record (brokerage-agreement E05-S11, UF-5, UF-7)", () => {
  it("brokerageAgreementTexts_onlyOldPathSayOnline_noSignatureClaim: only the five old-path texts say online; no text claims a signature, legal validity or notarisation; no owner area is left", () => {
    expect(TEXTS.length).toBeGreaterThan(100);
    const online = TEXTS.filter(([, text]) => /online/i.test(text)).map(([key]) => key);
    expect(online.sort()).toEqual(
      [
        "answer.confirmed",
        "answer.rejected",
        "activation.oldPath",
        "history.events.OWNER_CONFIRMED",
        "history.events.OWNER_REJECTED",
      ].sort(),
    );
    expect(TEXTS.filter(([, text]) => /signature|legally valid|notari[sz]ed/i.test(text))).toEqual([]);
    expect(Object.hasOwn(en.BrokerageAgreement, "owner")).toBe(false);
  });

  it("refusalReasons_fourTypes_eachHasText: the activation refusal offers a text for each of the four reasons", () => {
    const refusal: Record<string, unknown> = en.BrokerageAgreement.activation.refusal;
    for (const type of ["DOCUMENT_DIFFERS", "SIGNER_NOT_OWNER", "RECORD_WRONG", "OWNER_DENIED"]) {
      expect(typeof refusal[type]).toBe("string");
      expect((refusal[type] as string).trim()).not.toBe("");
    }
  });
});

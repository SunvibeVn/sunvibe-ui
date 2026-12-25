import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { P1, P2 } from "../../lib/checklist/fixtures.test-support";
import { checkGroupInput, spaceCodeSchema } from ".";
import { spaceCodeKey } from "./space-code-policy";

// The one table of cases for the code of a space, a byte for byte copy of the server's
// modules/survey-service/src/test/resources/checklist/space-codes.json (SpaceCodeRulesTest). A change of one is a change
// of both: copy the server's file and set the digest again.
type Pair = { first: string; second: string; same: boolean };
type Code = { code: string; problem: "phone" | "noLetterOrDigit" | null };

const TABLE_SHA256 = "62f28453eb169a78e380ab591cd7c7501d56a266486b7625b9907ad9af2d8158";
const bytes = readFileSync(new URL("./space-codes.json", import.meta.url));
const table = JSON.parse(bytes.toString("utf8")) as { pairs: Pair[]; codes: Code[] };

const PROBLEMS = { phone: "codePhone", noLetterOrDigit: "codeNoLetterOrDigit" } as const;
const VOWELS = [..."aăâeêioôơuưy"];
const TONES = [..."\u0300\u0301\u0303\u0309\u0323"];

/** What the page says of the codes of G1, in this order. */
function problemsOf(...codes: string[]) {
  const ids = [P1, P2];
  const spaces = codes.map((code, index) => ({ spaceId: ids[index], code, location: "Floor 1", description: null }));
  const input = { rentalScope: "PARTS", spaces } as unknown as Parameters<typeof checkGroupInput<"identification">>[1];
  const problems = checkGroupInput("identification", input, { today: "2026-10-24", arrivalDate: "2026-10-23", viewerUserId: "me" });
  return codes.map((_, index) => problems[`content.spaces.${index}.code`] ?? null);
}

describe("the code of a space (survey-checklist US-1 AC-3, amendment SV-445)", () => {
  it("isTheTableOfTheServer", () => {
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(TABLE_SHA256);
    expect(table.pairs.length).toBeGreaterThan(0);
    expect(table.codes.length).toBeGreaterThan(0);
  });

  it.each(table.pairs)("pair_isOneCodeOrTwo, the second is refused: $first | $second", ({ first, second, same }) => {
    expect(problemsOf(first, second)).toEqual([null, same ? "duplicate" : null]);
    expect(problemsOf(second, first)).toEqual([null, same ? "duplicate" : null]);
    expect(problemsOf(first.normalize("NFD"), second)).toEqual([null, same ? "duplicate" : null]);
  });

  it.each(table.codes)("code_isTakenOrRefusedForItsReason: $code", ({ code, problem }) => {
    const result = spaceCodeSchema.safeParse(code);
    expect(result.success ? null : result.error.issues[0].message).toBe(problem === null ? null : PROBLEMS[problem]);
  });

  it("toneMark_onEitherVowelOfTwo_isOneCode, another tone is another code", () => {
    for (const one of VOWELS) {
      for (const two of VOWELS) {
        const keys = TONES.map((tone) => {
          const key = spaceCodeKey(`B${one}${tone}${two} 1`);
          expect(spaceCodeKey(`b${one}${two}${tone}  1`), `${one}${two}`).toBe(key);
          return key;
        });
        expect(new Set([...keys, spaceCodeKey(`B${one}${two} 1`)]).size, `${one}${two}`).toBe(TONES.length + 1);
      }
    }
  });
});

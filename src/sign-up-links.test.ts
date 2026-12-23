import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.join(process.cwd(), "src");

/** Every source file but the tests and the generated client, by its address from the repo's root. */
const sources: Record<string, string> = Object.fromEntries(
  readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name) && !name.startsWith("api/generated/"))
    .map((name) => [`src/${name}`, readFileSync(path.join(SRC, name), "utf8")]),
);

/** Code that names a sign-up address: the route constants, or the address itself. Comments are left out. */
const NAMES_SIGN_UP = /\bAUTH_ROUTES\.signUp|\bsignUp\w*[^;]*\}\s*=\s*AUTH_ROUTES|\/sign-up\b(?!-)/;
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// SV-136: while sign-up is closed no page may link to it. This is every file that names a sign-up address, with what
// keeps it out of a closed build. A new one has to choose: read publicEnv.signUpOpen, or live inside a sign-up page. That
// each link really follows the switch is held by the closed-state render tests of these files and by
// e2e/sign-up-closed.spec.ts.
const KNOWN: Record<string, "reads the switch" | "only on a sign-up page" | "no link"> = {
  "src/app/(auth)/login/page.tsx": "reads the switch",
  "src/app/(auth)/sign-up/page.tsx": "reads the switch",
  "src/app/(auth)/sign-up/phone/page.tsx": "reads the switch",
  "src/features/auth/components/auth-mode.tsx": "reads the switch",
  "src/features/marketing/components/search-section.tsx": "reads the switch",
  "src/features/auth/components/sign-up-conflict.tsx": "only on a sign-up page",
  "src/features/auth/components/sign-up-verify-form.tsx": "only on a sign-up page",
  "src/features/auth/lib/sign-up-flow.ts": "only on a sign-up page",
  "src/features/auth/lib/sign-up-phone-flow.ts": "only on a sign-up page",
  "src/features/auth/lib/signup-progress.ts": "only on a sign-up page",
  "src/features/auth/constants.ts": "no link",
  "src/i18n/screen-language.ts": "no link",
};

describe("links to sign-up", () => {
  it("signUpLinks_everyFileIsKnown", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(300);
    const found = Object.keys(sources).filter((name) => NAMES_SIGN_UP.test(withoutComments(sources[name])));
    expect(found.sort()).toEqual(Object.keys(KNOWN).sort());
  });

  it("signUpLinks_filesThatShowOne_readTheSwitch", () => {
    for (const [path, why] of Object.entries(KNOWN)) {
      if (why === "reads the switch") expect(sources[path], path).toContain("publicEnv.signUpOpen");
    }
  });

  // What "only on a sign-up page" rests on: the parts of a sign-up are used by each other and by the pages under /sign-up,
  // which are the closed notice in a closed build, and by nothing else.
  it("signUpParts_areUsedOnlyByTheSignUpPages", () => {
    const IMPORTS_A_PART = /\bfrom\s+"[^"]*\/(?:sign-up|signup)-[\w-]+"|\bimport\(\s*"[^"]*\/(?:sign-up|signup)-[\w-]+"/;
    const NAMES_A_PART = /\bSignUp\w*(?:Form|Section|Notice)\b/;
    const users = Object.keys(sources).filter((path) => {
      const code = withoutComments(sources[path]);
      return IMPORTS_A_PART.test(code) || NAMES_A_PART.test(code);
    });
    const isPart = /^src\/(?:app\/\(auth\)\/sign-up\/|features\/auth\/(?:components|lib)\/sign-?up-)/;
    const outside = users.filter((path) => !isPart.test(path));

    expect(users.length).toBeGreaterThan(10);
    expect(outside.sort()).toEqual([
      "src/features/auth/index.ts",
      "src/features/auth/lib/mask-phone.ts", // the type of the progress
      "src/features/auth/phone.ts",
      "src/features/auth/session/session-store.ts", // clears the progress when a session starts or ends
    ]);
  });

  it("signUpLinks_noneInTheMessages", () => {
    for (const name of ["vi", "en"]) {
      expect(readFileSync(path.join(SRC, `i18n/messages/${name}.json`), "utf8"), name).not.toContain("/sign-up");
    }
  });
});

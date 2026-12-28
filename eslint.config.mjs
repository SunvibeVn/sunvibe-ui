import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

import focusReadWaits from "./scripts/eslint/focus-read-waits.mjs";

// In flat config a later block replaces the options of a rule, so every block below repeats this pattern.
const FEATURE_PUBLIC_API = {
  group: [
    "@/features/*/*",
    "!@/features/*/proxy",
    "!@/features/*/client",
    "!@/features/auth/phone",
    "!@/features/auth/public",
    "!@/features/workspace/public",
    "!@/features/lead-shared/session-sync",
  ],
  message:
    "Import from the feature's public API (e.g. '@/features/owner-leads'), not its internals. src/proxy.ts may use '@/features/<name>/proxy'; Client Components may use '@/features/<name>/client'; only phone routes may use '@/features/auth/phone'; only the root layout, (marketing) and (public-listing) may use '@/features/auth/public' and '@/features/workspace/public'; only the root layout may use '@/features/lead-shared/session-sync'.",
};

// The root layout and the public pages load no auth form, zod or staff screen through a barrel (W33, S-11).
const PUBLIC_PAGE_BARRELS = [
  {
    name: "@/features/auth",
    message: "The root layout, (marketing) and (public-listing) import '@/features/auth/public': the barrel brings the auth forms and zod.",
  },
  {
    name: "@/features/workspace",
    message: "The root layout, (marketing) and (public-listing) import '@/features/workspace/public': the barrel brings the staff screens.",
  },
];

const NOT_OWNER_LEADS = {
  group: ["@/features/owner-leads*", "**/owner-leads", "**/owner-leads/**"],
  message: "This feature sits below owner-leads and never imports it: the lead page passes in what is needed.",
};

const NOT_SURVEYS = {
  group: ["@/features/surveys*", "**/surveys", "**/surveys/**"],
  message: "lead-shared sits below surveys and never imports it.",
};

// Any `.fetch()` call of an E2E file, except one whose error goes at once to a function that takes no error.
const BARE_FORWARD =
  'CallExpression:matches([callee.property.name="fetch"], [callee.property.value="fetch"])' +
  ':not(CallExpression[arguments.0.type="ArrowFunctionExpression"][arguments.0.params.length=0] > ' +
  'MemberExpression.callee[property.name="catch"] > CallExpression.object)';

// A call of an E2E file that types what it reads from a `password` property or a `..._PASSWORD` variable.
const SEED_CREDENTIAL =
  ":matches(MemberExpression[property.name=/password$/i], MemberExpression[property.value=/password$/i])";
const TYPED_SEED_CREDENTIAL =
  "CallExpression:matches([callee.property.name=/^(fill|type|pressSequentially|insertText)$/], " +
  "[callee.property.value=/^(fill|type|pressSequentially|insertText)$/])" +
  `:has(${SEED_CREDENTIAL}.arguments, .arguments ${SEED_CREDENTIAL})`;

// A one-line text field without `spellCheck={false}`. A date, a number or a choice holds no words.
const FIELD_WITHOUT_SPELL_CHECK =
  "JSXOpeningElement[name.name=/^[Ii]nput$/]" +
  ':not(:has(> JSXAttribute[name.name="spellCheck"]))' +
  ':not(:has(> JSXAttribute[name.name="type"][value.value=/^(date|datetime-local|time|month|number|radio|checkbox|file|hidden)$/]))';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Features expose a public API through their index.ts only.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [FEATURE_PUBLIC_API] }],
    },
  },
  {
    files: ["src/app/layout.tsx", "src/app/(marketing)/**/*.{ts,tsx}", "src/app/(public-listing)/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { paths: PUBLIC_PAGE_BARRELS, patterns: [FEATURE_PUBLIC_API] }],
    },
  },
  {
    files: ["src/features/surveys/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [FEATURE_PUBLIC_API, NOT_OWNER_LEADS] }],
    },
  },
  {
    files: ["src/features/lead-shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [FEATURE_PUBLIC_API, NOT_OWNER_LEADS, NOT_SURVEYS] }],
    },
  },
  {
    // The text fields use the same attributes.
    files: ["src/features/**/*.tsx", "src/app/**/*.tsx"],
    ignores: ["src/features/auth/**", "src/features/listing-search/**", "src/**/*.test.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: FIELD_WITHOUT_SPELL_CHECK,
          message: "Give a text field spellCheck={false}, as the other fields of these pages have (Textarea has it by itself).",
        },
        {
          selector: 'JSXAttribute[name.name="spellCheck"]:not([value.expression.value=false])',
          message: "Write spellCheck={false}, as the other fields of these pages have.",
        },
        {
          selector: 'JSXOpeningElement[name.name="textarea"]',
          message: "Use Textarea of @/components/ui/textarea: it has the attributes the text fields share.",
        },
      ],
    },
  },
  {
    files: ["src/**/*.test.tsx"],
    plugins: { sunvibe: { rules: { "focus-read-waits": focusReadWaits } } },
    rules: { "sunvibe/focus-read-waits": "error" },
  },
  {
    files: ["e2e/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: BARE_FORWARD,
          message: "For a routed request, use forwardRequest(route) of e2e/support/forward-request.ts: its error text is fixed (SV-418).",
        },
        {
          selector: TYPED_SEED_CREDENTIAL,
          message: "One shared way to type seed credentials: fillSeedPassword(field, password) of e2e/support/auth.ts.",
        },
      ],
    },
  },
  {
    files: ["e2e/workspace/*.spec.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              importNames: ["test"],
              message: "Import test from ../support/failed-page-report: a red run of this suite then says what its pages did (SV-532).",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated from sunvibe-server/api/openapi.json by `npm run gen:api`.
    "src/api/generated/**",
  ]),
]);

export default eslintConfig;

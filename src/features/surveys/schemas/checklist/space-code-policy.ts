import { containsSeparatedPhoneNumber } from "@/lib/text/phone-in-text";

import { cleanText } from "../survey/survey-text";

// The rules for the code of a space beyond its length and characters (survey-checklist US-1 AC-3, amendment SV-445), the
// same as the server's SpaceCodeRules and held to them by space-codes.json.

/** Grave, acute, tilde, hook above and dot below. The hat, breve and horn make another letter and are not among them. */
const TONES = /[\u0300\u0301\u0303\u0309\u0323]/g;
/** Vowels in a row with their marks, in lower-case NFD. */
const VOWELS = /(?:[aeiouy]\p{M}*)+/gu;

const tonesLast = (vowels: string): string => vowels.replace(TONES, "") + (vowels.match(TONES) ?? []).join("");

/**
 * Two codes with the same key are one code: upper and lower case, runs of spaces and the vowel that carries the tone mark
 * make no difference. Only for comparing; the code is shown and sent as typed.
 */
export const spaceCodeKey = (code: string): string =>
  cleanText(code).toLowerCase().replace(/ +/g, " ").normalize("NFD").replace(VOWELS, tonesLast);

export const hasLetterOrDigit = (code: string): boolean => /[\p{L}\p{N}]/u.test(code);

/**
 * In a code every separator stands between digits as a space does. Free text has its own rule. The shared rule reads any sign
 * so; a code may hold only a dot, `_`, `/` and a dash, which are the server's.
 */
export const codeHoldsPhoneNumber = (code: string): boolean => containsSeparatedPhoneNumber(cleanText(code));

/** Digits enough for a phone number whose last one is still to come, whatever stands between them. */
export const mayBecomePhoneNumber = (code: string): boolean => (code.match(/\d/g) ?? []).length >= 9;

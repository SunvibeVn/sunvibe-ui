// The server's rule (PhoneNumberDetector, survey-schedule spec A-14 as amended for SV-212 by the phone detector spec
// 2026-11-15, section 4): free text staff type must not hold a Vietnamese phone number, so a third party's number is
// never stored (survey BR-4). The UI checks the same way so the refusal shows at the field before saving; the server
// stays the authority. The number is matched on the text itself: a candidate never starts or ends inside a run of
// digits glued by a dot or a dash; a space and a colon are edges; a valid date or clock time is never part of a number.

/** Invisible format characters (zero-width space, soft hyphen, word joiner, direction marks). */
const INVISIBLE = /\p{Cf}/gu;
/** A valid date d.m.yyyy or d-m-yyyy (one repeated dot or dash, year 1900-2099), not next to a digit; masked. */
const DATE = /(?<!\d)(?:0?[1-9]|[12]\d|3[01])([.\p{Pd}−])(?:0?[1-9]|1[0-2])\1(?:19|20)\d{2}(?!\d)/gu;
/** A clock time h:mm or hh:mm (hour 0-23), with no digit or colon on either side; masked. */
const TIME = /(?<![\d:])(?:[01]?\d|2[0-3]):[0-5]\d(?![\d:])/gu;
/**
 * An optional "+", then 84 or 0, then 9 or 10 digits, with spaces, dots, dashes or brackets allowed between them. It
 * does not start after a digit, or after a dash or dot that follows a digit, and does not end before a digit, or before
 * a dash or dot that comes before a digit.
 */
const PHONE =
  /(?<!\d)(?<!\d[\p{Pd}−.])(?:\+[\s\p{Z}\p{Pd}−.()]*)?(?:8[\s\p{Z}\p{Pd}−.()]*4|0)(?:[\s\p{Z}\p{Pd}−.()]*\d){9,10}(?!\d)(?![\p{Pd}−.]\d)/u;
/** A valid date d.m.yy or d-m-yy that is no part of a longer run of digits, dots and dashes; masked for `PHONE_START`. */
const SHORT_DATE =
  /(?<!\d)(?<!\d[\p{Pd}−.])(?:0?[1-9]|[12]\d|3[01])([.\p{Pd}−])(?:0?[1-9]|1[0-2])\1\d{2}(?!\d)(?![\p{Pd}−.]\d)/gu;
/** A month with its year, mm.yyyy or mm-yyyy (1900-2099), with no other digit beside it; masked for `PHONE_START`. */
const MONTH =
  /(?=[01]\d)(?<!\d[\s\p{Z}\p{Pd}−.()]*)(?:0[1-9]|1[0-2])[.\p{Pd}−](?:19|20)\d{2}(?![\s\p{Z}\p{Pd}−.()]*\d)/gu;
/**
 * 0 or +84, then the first digit of a real prefix, then 4 to 7 digits: fewer than a number has. The separators and the
 * edges are those of `PHONE`.
 */
const PHONE_START =
  /(?<!\d)(?<!\d[\p{Pd}−.])(?:\+[\s\p{Z}\p{Pd}−.()]*8[\s\p{Z}\p{Pd}−.()]*4|0)[\s\p{Z}\p{Pd}−.()]*[235789](?:[\s\p{Z}\p{Pd}−.()]*\d){4,7}(?!\d)(?![\p{Pd}−.]\d)/u;
/** Put where a date or a clock time was, so the match sees neither a digit nor a separator there. */
const MASK = "_";

/** The text as the rules read it: plain spaces and digits, nothing invisible, dates and clock times masked. */
function masked(text: string): string {
  // NFKC turns no-break and thin spaces into plain spaces and full-width digits into ASCII ones.
  return text.normalize("NFKC").replace(INVISIBLE, "").replace(DATE, MASK).replace(TIME, MASK);
}

/** True when `text` holds a Vietnamese phone number; false for blank text. */
export const containsPhoneNumber = (text: string): boolean => PHONE.test(masked(text));

/**
 * True when `text` holds a phone number once every sign that is neither a letter nor a digit is read as a space: for a
 * search whose text goes into an address, and for the code of a space (survey-checklist US-1 AC-3). It finds more than the
 * rule above, dates and lists of numbers too when their digits add up to a phone number. Free text that is stored has the
 * rule above, the server's.
 */
export const containsSeparatedPhoneNumber = (text: string): boolean =>
  containsPhoneNumber(text.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, " "));

/**
 * True when `text` holds what may be the beginning of a phone number that is still being typed (survey-checklist
 * AS-D2). Only an automatic save asks; the server and a pressed Save know complete numbers only. Known limits: other
 * digits of that shape are found too (an amount, a meter reading, a range of rooms or hours), and a number
 * written 84 without its plus, or with the 0 joined to +84, is not.
 */
export const containsPhoneNumberStart = (text: string): boolean => PHONE_START.test(masked(text).replace(SHORT_DATE, MASK).replace(MONTH, MASK));

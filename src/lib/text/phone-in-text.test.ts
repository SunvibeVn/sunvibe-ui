import { describe, expect, it } from "vitest";

import { containsPhoneNumber, containsPhoneNumberStart, containsSeparatedPhoneNumber } from "./phone-in-text";

// The vectors of the server's PhoneNumberDetectorTest (spec A-14, W15-7): the UI refuses what the server refuses.
describe("containsPhoneNumber (survey BR-4, spec A-14)", () => {
  it.each([
    "0905 123 456",
    "+84.905.123.456",
    "(+84) 905 123 456",
    "84905123456",
    "0236 3812 345",
    "gọi 0905-123-456 nhé",
    "(0236) 3812-345",
    "SĐT:0905123456.",
  ])("finds %s", (text) => {
    expect(containsPhoneNumber(text)).toBe(true);
  });

  it.each([
    "0905 123 456",
    "0905 123 456",
    "0905 123 456",
    "０９０５１２３４５６",
    "gọi +84 905 123 456",
  ])("finds a number with other spaces or full-width digits: %s", (text) => {
    expect(containsPhoneNumber(text)).toBe(true);
  });

  it.each([
    "0905–123–456",
    "0905 – 123 – 456",
    "0905‑123‑456",
    "0905—123—456",
    "0905−123−456",
    "0905\u200b123\u200b456",
    "0905\u00ad123\u00ad456",
    "0905\u2060123\u2060456",
  ])("finds a number split by dashes or invisible characters: %s", (text) => {
    expect(containsPhoneNumber(text)).toBe(true);
  });

  it.each([
    "tầng 12, căn 1203",
    "K12/5 Lê Duẩn",
    "25-10-2026",
    "25–10–2026",
    "",
    "   ",
    "giá 15 000 000 đồng",
    "0905 123 45",
    "10:00 - 11:30",
    "mã 1090512345678",
  ])("does not flag %j", (text) => {
    expect(containsPhoneNumber(text)).toBe(false);
  });

  // Pin rows P-1 to P-10 of the vector table (phone detector spec 2026-11-15, section 5): today's answers, kept.
  it.each([
    "giá 15.000.000 đồng",
    "1.250.000",
    "T3-01.05",
    "từ 08:30 đến 17:00",
    "06.11.2026-07.11.2026",
    "2026-11-06 09:00",
  ])("keeps today's answer: not a number %j", (text) => {
    expect(containsPhoneNumber(text)).toBe(false);
  });

  it.each([
    "84.000.000.000",
    "Owner mobile 0905 123 456",
    "Call the owner on 0901 234 567",
    "0901234567",
  ])("keeps today's answer: a number %s", (text) => {
    expect(containsPhoneNumber(text)).toBe(true);
  });

  // Rows R-1 to R-10 of the vector table (phone detector spec 2026-11-15, section 5; SV-212).
  it.each([
    "Gặp chủ 06.11.2026 09:00",
    "Gặp chủ 06.11.2026 09h00",
    "Gặp chủ 06-11-2026 10 giờ",
    "Gặp chủ 06. 11. 2026 09:00",
  ])("does not flag a date with a time: %j", (text) => {
    expect(containsPhoneNumber(text)).toBe(false);
  });

  it.each([
    "Tầng 3 0905 123 456",
    "0905 123 456 15 phút",
    "06.11.2026 0905 123 456",
    "Gặp chủ 06.11.2026 09:00, gọi 0905123456",
  ])("finds a number right after another number: %s", (text) => {
    expect(containsPhoneNumber(text)).toBe(true);
  });

  it.each(["SĐT1:0905123456", "0905123456:15"])("finds a number next to a colon: %s", (text) => {
    expect(containsPhoneNumber(text)).toBe(true);
  });
});

// The examples of SV-442: what an automatic save waits for while a number is being typed (survey-checklist AS-D2).
describe("containsPhoneNumberStart (survey-checklist AS-D2)", () => {
  it.each([
    "call 0900 000 00",
    "0900 00",
    "028 3822 00",
    "+84 900 000 0",
    // The shortest and the longest start of each form, and the separators and digits of a complete number.
    "090000",
    "090000000",
    "+8490000",
    "+84900 000 00",
    "(+84) 900-000-0",
    "0900–000–00",
    "0900\u200b000\u200b00",
    "０９００００",
    "from 05.12.26, call 0900 000 0",
    "from 08:30, call 0900 000 0",
  ])("finds %j", (text) => {
    expect(containsPhoneNumber(text)).toBe(false);
    expect(containsPhoneNumberStart(text)).toBe(true);
  });

  it.each([
    "rent 8.400.000",
    "84.500.000 a month",
    "meter 004512",
    "meter 0123456",
    "from 05.12.26",
    "05-12-20",
    "05.12.26 - 07.12.26",
    "850.000",
    "P.0801",
    "08:30 to 09:00",
    "from 05.12.2026 09:00",
    "",
    "   ",
  ])("does not find %j", (text) => {
    expect(containsPhoneNumberStart(text)).toBe(false);
  });

  it("does not take the first pairs of a longer number for a date", () => {
    expect(containsPhoneNumberStart("09.05.12.34")).toBe(true);
    expect(containsPhoneNumberStart("09-05-12-34-5")).toBe(true);
  });

  it.each(["repainted 08-2025", "from 09.2026", "09.1990", "08-2025, then 09-2025", "from 05.12.26 to 02.2027"])(
    "takes a month with its year for no number: %j",
    (text) => {
      expect(containsPhoneNumberStart(text)).toBe(false);
    },
  );

  it.each(["09.1990.1", "09.1990 1", "09.1990.123", "09.19901", "090 09.1990", "02.1890", "02.2100"])(
    "finds %j, which is more or other than a month with its year",
    (text) => {
      expect(containsPhoneNumber(text)).toBe(false);
      expect(containsPhoneNumberStart(text)).toBe(true);
    },
  );

  it("a complete number that begins like a month with its year is still a number", () => {
    expect(containsPhoneNumber("09.1990.1234")).toBe(true);
  });

  // Known limits, accepted with the rule: what is found only waits for Save, the others go.
  it.each([
    ["0.500.000", true],
    ["meter 0298765", true],
    ["rooms 0801-0805", true],
    ["open 0800 - 2200", true],
    ["rent 5 050 000", true],
    ["from 09 2026", true],
    ["painted 100 m2 (08-2025)", true],
    ["+840900 000 0", false],
    ["+84-0900 000 00", false],
    ["09.05.12 345", false],
    ["84 900 000 00", false],
    ["0900 0", false],
  ])("known limit %j: %s", (text, found) => {
    expect(containsPhoneNumberStart(text)).toBe(found);
  });
});

describe("containsSeparatedPhoneNumber", () => {
  it.each(["0905123456", "0905/123/456", "0905_123_456", "1.0905123456", "+84/905/123/456", "0905\uFF0F123\uFF0F456", "(+84) 905 123 456", "1-0901234567", "101\u20130901234567", "0901234567\u2212101", "0901,234,567", "0901:234:567", "0901\\234\\567"])("finds %s", (text) => {
    expect(containsSeparatedPhoneNumber(text)).toBe(true);
  });

  it.each(["", "SV-HOU-000123", "120/84 Lê Lợi", "Lô 12-14, đường 3/2", "0905/123", "01/01/2026"])("leaves %j alone", (text) => {
    expect(containsSeparatedPhoneNumber(text)).toBe(false);
  });
});
